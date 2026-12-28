import json
import uuid
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator, cast

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from fact_checker.config import get_settings
from fact_checker.graph import (
    build_fact_check_graph,
    create_postgres_pool,
    init_checkpointer,
)
from fact_checker.state import FactCheckState, VerdictLabel

# =====================================================================
# Pydantic API Contracts (Request / Response Schemas)
# =====================================================================


class FactCheckRequest(BaseModel):

    claim: str = Field(..., min_length=5, max_length=2000, description="Factual claim to verify")
    max_iterations: int | None = Field(default=None, ge=1, le=5, description="Optional override for maximum research-and-judge cycles")
    thread_id: str | None = Field(
        default=None,
        description="Optional client-supplied thread ID, auto-generated if omitted",
    )

class ResumeRequest(BaseModel):
    editor_note: str = Field(
        default="Approved by human editor.",
        max_length=1000,
        description="Audit note explaining human approval or verdict adjustment",
    )
    override_verdict: VerdictLabel | None = Field(
        default=None,
        description="Optional verdict override, keeps the Judge's draft verdict if None",
    )


class ThreadStatusResponse(BaseModel):
    thread_id: str
    status: str     # "COMPLETED" | "AWAITING_HUMAN_REVIEW" | "NOT_FOUND"
    next_nodes: list[str]
    state: dict[str, Any]



# =====================================================================
# Application Lifespan (Single Shared Supabase Pool & Compiled Graph)
# =====================================================================


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Initialize the Supabase PostgreSQL connection pool and LangGraph checkpointer
    once at startup, and cleanly close sockets on shutdown.
    """

    pool = await create_postgres_pool()
    try:
        checkpointer = await init_checkpointer(pool=pool)
        app.state.pool = pool
        app.state.graph = build_fact_check_graph(checkpointer=checkpointer)
        yield
    finally:
        await pool.close()

app = FastAPI(
    title="Adversarial Fact-Checker & Due Diligence API",
    version="1.0.0",
    lifespan=lifespan,
)

# Allow local React/vite dev server 
# app.add_middleware(
#     CORSMiddleware,
#     allow_origins=["http://localhost:5173", "http://localhost:3000"],
#     allow_credentials=True,
#     allow_methods=["*"],
#     allow_headers=["*"],
# )

# Allow configured frontend origins (localhost defaults for local dev, CORS_ORIGINS env var in prod)
settings = get_settings()
allow_origins = [
    origin.strip()
    for origin in settings.cors_origins.split(",")
    if origin.strip().rstrip("/")
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================================
# API Endpoints (Health, SSE Streaming, State Inspection, HITL Resume)
# =====================================================================


@app.get("/health")
async def health_check() -> dict[str, str]:
    settings = get_settings()
    return {
        "status": "ok",
        "judge_model": settings.judge_model,
        "research_model" : settings.research_model,
    }


@app.post("/api/fact-check/stream")
async def stream_fact_check(payload: FactCheckRequest, request: Request) -> EventSourceResponse:
    """
    Start a new fact-check workflow and stream real-time superstep updates via SSE.
    Emits:
      - 'session_started': initial thread_id
      - 'node_update': fired as proponent, skeptic, judge, or refine_queries finishes
      - 'hitl_required': fired if confidence < threshold and graph pauses at human_review
      - 'completed': fired when format_report finishes and reaches END
    """

    settings = get_settings()
    graph = request.app.state.graph

    thread_id = payload.thread_id or f"fc-{uuid.uuid4().hex[:10]}"
    config = {"configurable": {"thread_id": thread_id}}

    initial_state: FactCheckState = {
        "claim": payload.claim.strip(),
        "max_iterations": payload.max_iterations or settings.default_max_iterations,
        "iteration": 1,
    }

    async def event_generator() -> AsyncGenerator[dict[str, str], None]:
        yield {
            "event": "session_started",
            "data": json.dumps({"thread_id": thread_id, "claim": initial_state["claim"]}),
        }

        try:
            async for event in graph.astream(initial_state, config=config, stream_mode="updates"):
                # Stop streaming if client disconnects mid-request
                if await request.is_disconnected():
                    break

                for node_name, update in event.items():
                    yield {
                        "event": "node_update",
                        "data": json.dumps(
                            {
                                "thread_id": thread_id,
                                "node": node_name,
                                "update": update,
                            },
                            default=str,
                        ),
                    }

            # Inspect persisted Supabase checkpoint after stream loop exits
            snapshot = await graph.aget_state(config)
            next_nodes = list(snapshot.next)

            if "human_review" in next_nodes:
                yield {
                    "event": "hitl_required",
                    "data": json.dumps(
                        {
                            "thread_id": thread_id,
                            "status": "AWAITING_HUMAN_REVIEW",
                            "state": snapshot.values,
                        },
                        default=str,
                    ),
                }
            else:
                yield {
                    "event": "completed",
                    "data": json.dumps(
                        {
                            "thread_id": thread_id,
                            "status": "COMPLETED",
                            "state": snapshot.values,
                        },
                        default=str,
                    ),
                }

        except Exception as exc:
            yield {
                "event": "error",
                "data": json.dumps({"thread_id": thread_id, "detail": str(exc)}),
            }

    return EventSourceResponse(event_generator())


@app.get("/api/fact-check/{thread_id}", response_model=ThreadStatusResponse)
async def get_thread_state(thread_id: str, request: Request) -> ThreadStatusResponse:
    """
    Fetch the latest persisted state of any investigation thread from Supabase PostgreSQL.
    """
    graph = request.app.state.graph
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config)

    if not snapshot or not snapshot.values:
        raise HTTPException(status_code=404, detail=f"Thread '{thread_id}' not found.")

    next_nodes = list(snapshot.next)
    status = "AWAITING_HUMAN_REVIEW" if "human_review" in next_nodes else "COMPLETED"

    return ThreadStatusResponse(
        thread_id=thread_id,
        status=status,
        next_nodes=next_nodes,
        state=dict(snapshot.values),
    )


@app.post("/api/fact-check/{thread_id}/resume", response_model=ThreadStatusResponse)
async def resume_human_review(
    thread_id: str,
    payload: ResumeRequest,
    request: Request,
) -> ThreadStatusResponse:
    """
    Human-in-the-Loop (HITL) resume endpoint.
    Applies the human editor's approval or verdict override to the saved Supabase checkpoint
    and resumes graph execution through human_review -> format_report -> END.
    """
    graph = request.app.state.graph
    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config)

    if not snapshot or not snapshot.values:
        raise HTTPException(status_code=404, detail=f"Thread '{thread_id}' not found.")

    if "human_review" not in snapshot.next:
        raise HTTPException(
            status_code=409,
            detail=f"Thread '{thread_id}' is not paused at human_review (next={list(snapshot.next)}).",
        )

    state_patch: dict[str, Any] = {
        "editor_override_note": payload.editor_note.strip(),
    }
    if payload.override_verdict is not None:
        state_patch["verdict"] = cast(VerdictLabel, payload.override_verdict)

    # Patch state in Supabase while preserving next_nodes = ("human_review",)
    await graph.aupdate_state(config, state_patch)

    # Resume execution from the paused checkpoint until END
    await graph.ainvoke(None, config=config)

    final_snapshot = await graph.aget_state(config)
    return ThreadStatusResponse(
        thread_id=thread_id,
        status="COMPLETED",
        next_nodes=list(final_snapshot.next),
        state=dict(final_snapshot.values),
    )
