from typing import Literal
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.graph import START, END, StateGraph
from psycopg_pool import AsyncConnectionPool

from fact_checker.config import get_settings
from fact_checker.nodes import (
    format_report_node,
    human_review_node,
    judge_node,
    proponent_node,
    refine_queries_node,
    skeptic_node,
)
from fact_checker.state import FactCheckState

RouteTarget = Literal["refine_queries", "human_review", "format_report"]


def route_after_judge(state: FactCheckState) -> RouteTarget:
    """
    Deterministic conditional router evaluated right after judge_node completes.
    Priority order:
      1. Loop for deeper evidence if insufficient AND iteration budget remains.
      2. Escalate to Human-in-the-Loop if confidence is below threshold and not yet reviewed.
      3. Proceed directly to final report formatting.
    """

    settings = get_settings()
    iteration = state.get("iteration", 1)
    max_iterations = state.get("max_iterations", settings.default_max_iterations)
    evidence_sufficient = state.get("evidence_sufficient", True)
    confidence = state.get("confidence", 0.0)
    human_reviewed = state.get("human_reviewed", False)

    # Bounded self-correction cycle
    if not evidence_sufficient and iteration < max_iterations:
        return "refine_queries"

    # Confidence-gated HITL escalation
    if confidence < settings.confidence_threshold and not human_reviewed:
        return "human_review"

    # High-confidence or human-approved path
    return "format_report"

def build_fact_check_graph(checkpointer: BaseCheckpointSaver | None = None):
    """
    Construct and compile the adversarial Fact-Checking StateGraph.
    """

    builder = StateGraph(FactCheckState)

    # Register all processing nodes
    builder.add_node("proponent", proponent_node)
    builder.add_node("skeptic", skeptic_node)
    builder.add_node("judge", judge_node)
    builder.add_node("refine_queries", refine_queries_node)
    builder.add_node("human_review", human_review_node)
    builder.add_node("format_report", format_report_node)

    # Initial parallel fan-out from START
    builder.add_edge(START, "proponent")
    builder.add_edge(START, "skeptic")

    # Fan-in synchronization barrier into judge
    builder.add_edge("proponent", "judge")
    builder.add_edge("skeptic", "judge")

    # Conditional branching after Judge evaluation
    builder.add_conditional_edges(
        "judge",
        route_after_judge,
        {
            "refine_queries": "refine_queries",
            "human_review": "human_review",
            "format_report": "format_report",
        },
    )

    # Cyclic loop back to parallel research nodes
    builder.add_edge("refine_queries", "proponent")
    builder.add_edge("refine_queries", "skeptic")

    # Post HITL and terminal edges
    builder.add_edge("human_review", "format_report")
    builder.add_edge("format_report", END)


    # Compile with durable checkpointer and HITL interrupt breakpoint

    return builder.compile(
        checkpointer=checkpointer,
        interrupt_before=["human_review"],
    )


async def create_postgres_pool() -> AsyncConnectionPool:
    """
    Create an async psycopg connection pool tuned for Supabase PostgreSQL.
    prepare_threshold=None prevents prepared-statement collisions with Supavisor poolers.
    """

    settings = get_settings()
    pool = AsyncConnectionPool(
        conninfo=settings.database_url,
        min_size=1,
        max_size=10,
        open=False,
        kwargs={
            "autocommit": True,
            "prepare_threshold": None,
        },
    )

    await pool.open()
    return pool

async def init_checkpointer(pool: AsyncConnectionPool) -> AsyncPostgresSaver:
    """
    Initialize LangGraph's PostgreSQL checkpointer and auto-create required checkpoint tables
    (checkpoints, checkpoint_blobs, checkpoint_writes) in Supabase if they do not exist yet.
    """
    checkpointer = AsyncPostgresSaver(pool)
    await checkpointer.setup()
    return checkpointer
