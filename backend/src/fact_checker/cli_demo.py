import asyncio
import sys
import uuid
from typing import cast

from fact_checker.config import get_settings
from fact_checker.graph import (
    build_fact_check_graph,
    create_postgres_pool,
    init_checkpointer,
)
from fact_checker.state import FactCheckState, VerdictLabel


async def run_cli_demo(claim: str, max_iterations: int | None = None) -> None:
    """
    End-to-end terminal harness demonstrating:
      1. Supabase PostgresSaver initialization
      2. Live node-by-node streaming via astream(stream_mode="updates")
      3. Automatic pause at interrupt_before=["human_review"] when confidence < threshold
      4. Interactive terminal approval/override and checkpoint resumption
    """

    settings = get_settings()
    pool = await create_postgres_pool()

    try:
        checkpointer = await init_checkpointer(pool=pool)
        graph = build_fact_check_graph(checkpointer=checkpointer)

        thread_id = f"demo-{uuid.uuid4().hex[:8]}"
        config = {"configurable": {"thread_id": thread_id}}

        initial_state: FactCheckState = {
            "claim": claim,
            "max_iterations": max_iterations or settings.default_max_iterations,
            "iteration": 1,
        }

        print("\n============================================================")
        print(f"THREAD ID : {thread_id}")
        print(f"CLAIM     : {claim}")
        print(f"MODEL     : {settings.judge_model}")
        print("============================================================\n")

        #  Stream graph execution superstep-by-superstep
        async for event in graph.astream(initial_state, config=config, stream_mode="updates"):
            for node_name, update in event.items():
                print(f"[NODE COMPLETED] -> {node_name}")
                if node_name == "judge":
                    print(
                        f"   Verdict: {update.get('verdict')} | "
                        f"Confidence: {update.get('confidence'):.2f} | "
                        f"Sufficient: {update.get('evidence_sufficient')}"
                    )
                    if not update.get("evidence_sufficient"):
                        print(f"   Follow-up Query: {update.get('missing_info_query')}")

                elif node_name == "refine_queries":
                    print(f"   Starting Round {update.get('iteration')} with focus: {update.get('search_focus')}")

        # Inspect persisted checkpoint state in Supabase
        snapshot = await graph.aget_state(config)

        # Handle Human-in-the-Loop (HITL) pause if triggered
        if "human_review" in snapshot.next:
            current = snapshot.values
            print("\n------------------------------------------------------------")
            print("[HITL INTERRUPT PAUSED] Confidence fell below threshold "
                  f"({current.get('confidence', 0.0):.2f} < {settings.confidence_threshold:.2f}).")
            print(f"Draft Verdict : {current.get('verdict')}")
            print(f"Rationale     : {current.get('rationale')}")
            print("------------------------------------------------------------")

            editor_note = input(
                "\nEnter Human Editor review note (or press Enter to approve draft verdict as-is): "
            ).strip()

            override_verdict = input(
                "Optional verdict override (VERIFIED_TRUE / MOSTLY_TRUE / MISLEADING_CONTEXT / "
                "VERIFIED_FALSE / UNVERIFIABLE) or Enter to keep draft: "
            ).strip()

            state_patch: dict = {
                "editor_override_note": editor_note or "Approved without modification by CLI reviewer.",
            }
            if override_verdict:
                state_patch["verdict"] = cast(VerdictLabel, override_verdict)

            # Patch checkpoint state in Supabase while keeping next node = human_review
            await graph.aupdate_state(config, state_patch)

            print("\n[RESUMING FROM CHECKPOINT]...\n")
            # Passing None resumes execution from the saved thread_id checkpoint
            await graph.ainvoke(None, config=config)
            snapshot = await graph.aget_state(config)

        # Print final deliverable from terminal state
        final_state = snapshot.values
        print("\n============================================================")
        print(final_state.get("final_report", "No final report generated."))
        print("============================================================\n")

    finally:
        await pool.close()


if __name__ == "__main__":
    default_claim = (
        "India's renewable energy capacity crossed 200 GW in 2024, accounting for over 45% "
        "of total installed electricity generation capacity."
    )
    user_claim = " ".join(sys.argv[1:]).strip() or default_claim
    asyncio.run(run_cli_demo(user_claim))

