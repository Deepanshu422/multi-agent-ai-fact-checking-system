import logging
from typing import TypeVar
import httpx
from google.genai.errors import APIError

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage, BaseMessage
from langchain_core.runnables import Runnable
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_google_genai.chat_models import GoogleGenerativeAIError
from langchain_groq import ChatGroq

from fact_checker.config import get_settings
from fact_checker.state import FactCheckState, JudgeEvaluation
from fact_checker.tools import run_parallel_searches


logger = logging.getLogger(__name__)
T = TypeVar("T")

_FALLBACK_EXCEPTIONS = (
    APIError,
    GoogleGenerativeAIError,
    httpx.HTTPError,
    TimeoutError,
)

def _build_llm(model_name: str, temperature: float = 0.0) -> BaseChatModel:
    """
    Provider-agnostic LLM factory.
    Routes to Groq when GROQ_API_KEY is configured, fallback to Gemini otherwise.
    """

    settings = get_settings()

    if settings.groq_api_key and not model_name.startswith("gemini"): 

        return ChatGroq(
            model=model_name,
            api_key=settings.groq_api_key,
            temperature=temperature,
            max_retries=2,
        )

    if settings.gemini_api_key:
        gemini_model = model_name if model_name.startswith("gemini") else "gemini-2.5-flash"

        return ChatGoogleGenerativeAI(
            model=gemini_model,
            api_key=settings.gemini_api_key,
            temperature=temperature,
            max_retries=2,
        )

    raise RuntimeError(
        "No valid LLM Provider found."
    )

def _build_judge_runnable(model_name: str, *, structured: bool, temperature: float = 0.0) -> Runnable[list[BaseMessage], object]:
    llm = _build_llm(model_name=model_name, temperature=temperature)

    if not structured:
        return llm
    if isinstance(llm, ChatGroq):
        return llm.with_structured_output(JudgeEvaluation, method="json_schema")

    return llm.with_structured_output(JudgeEvaluation)

async def _invoke_judge_with_fallback(messages: list[BaseMessage], *, structured: bool = False) -> object:
    settings = get_settings()

    primary = _build_judge_runnable(settings.judge_model, structured=structured)

    try:
        return await primary.ainvoke(messages)
    except _FALLBACK_EXCEPTIONS as exc:
        can_fallback = (
            bool(settings.groq_api_key)
            and settings.judge_fallback_model != settings.judge_model
        )

        if not can_fallback:
            raise

        logger.warning(
            "Primary judge model '%s' failed (%s). Falling back to '%s'.",
            settings.judge_model,
            exc,
            settings.judge_fallback_model,
        )
        fallback = _build_judge_runnable(
            settings.judge_fallback_model,
            structured=structured,
        )
        return await fallback.ainvoke(messages)

async def proponent_node(state: FactCheckState) -> dict:
    """
    Gather and synthesize primary evidence supporting the claim.
    Runs concurrently with skeptic_node in the same LangGraph superstep.
    """

    settings = get_settings()

    claim = state["claim"]
    iteration = state.get("iteration", 1)
    focus = state.get("search_focus", "").strip()

    queries = [
        f"{claim} official data primary source",
        f"{claim} {focus}".strip() if focus else f"{claim} statistics report",
    ]

    raw_evidence = await run_parallel_searches(queries=queries, num_results=4)

    llm = _build_llm(settings.research_model, temperature=0.0)

    messages = [
        SystemMessage(
            content=(
                "You are the Proponent Researcher in an adversarial fact-checking panel. "
                "Extract ONLY factual evidence, dates, numbers, and primary source URLs that "
                "support or contextualize the claim. Cite sources using [Source N] and URLs. "
                "Do not invent facts not present in the search digest."
            )
        ),
        HumanMessage(
            content=(
                f"Claim: {claim}\n"
                f"Investigation Round: {iteration}\n"
                f"Targeted Focus: {focus or 'General verification'}\n\n"
                f"Search Evidence: \n{raw_evidence}"
            )
        ),
    ]

    response = await llm.ainvoke(messages)
    brief = f"### Proponent Brief (Round {iteration})\n{response.content}"

    # Returned as a single-item list, operator.add reducer appends it to state["proponent_notes"]
    return {"proponent_notes": [brief]}


async def skeptic_node(state: FactCheckState) -> dict:
    """
    Gather and synthesize counter-evidence, missing context, or debunkings challenging the claim.
    Runs concurrently with proponent_node in the same LangGraph superstep.
    """
    settings = get_settings()
    claim = state["claim"]
    iteration = state.get("iteration", 1)
    focus = state.get("search_focus", "").strip()

    queries = [
        f"{claim} fact check debunked false misleading",
        f"{claim} criticism rebuttal {focus}".strip(),
    ]
    raw_evidence = await run_parallel_searches(queries, num_results=4)

    llm = _build_llm(settings.research_model, temperature=0.0)
    messages = [
        SystemMessage(
            content=(
                "You are the Skeptic Researcher in an adversarial fact-checking panel. "
                "Identify counter-evidence, cherry-picked statistics, outdated figures, or "
                "fact-check rebuttals challenging the claim. Cite sources using [Source N] and URLs. "
                "Remain strictly grounded in the retrieved search digest."
            )
        ),
        HumanMessage(
            content=(
                f"Claim: {claim}\n"
                f"Investigation Round: {iteration}\n"
                f"Targeted Focus: {focus or 'Counter-evidence & missing context'}\n\n"
                f"Search Evidence:\n{raw_evidence}"
            )
        ),
    ]
    response = await llm.ainvoke(messages)
    brief = f"### Skeptic Brief (Round {iteration})\n{response.content}"

    return {"skeptic_notes": [brief]}

async def judge_node(state: FactCheckState) -> dict:
    """
    Weigh accumulated Proponent and Skeptic briefs across all iterations and produce
    a deterministic JudgeEvaluation object.
    """

    settings = get_settings()
    claim = state["claim"]
    iteration = state.get("iteration", 1)
    max_iterations = state.get("max_iterations", settings.default_max_iterations)

    proponent_history = "\n\n".join(state.get("proponent_notes", [])) or "No supporting notes."
    skeptic_history = "\n\n".join(state.get("skeptic_notes", [])) or "No counter notes."

    # llm = _build_llm(settings.judge_model, temperature=0.0)

    # # use native JSON Schema structured output on Groq (required for gpt-oss-120b)
    # if isinstance(llm, ChatGroq):
    #     structured_judge = llm.with_structured_output(
    #         JudgeEvaluation,
    #         method="json_schema"
    #     )
    # else:
    #     structured_judge = llm.with_structured_output(JudgeEvaluation)

    messages = [
        SystemMessage(
            content=(
                "You are the Presiding Fact-Check Judge. Weigh the Proponent and Skeptic briefs "
                "objectively. Classify the claim into one of the exact verdict labels, assign a "
                "calibrated confidence score (0.0 to 1.0), and decide if evidence_sufficient is True. "
                "Set evidence_sufficient=False ONLY when critical primary numbers or official records "
                "are missing and another targeted search round can resolve them."
            )
        ),
        HumanMessage(
            content=(
                f"Claim Under Review: {claim}\n"
                f"Completed Round: {iteration} of {max_iterations}\n\n"
                f"=== ACCUMULATED PROPONENT EVIDENCE ===\n{proponent_history}\n\n"
                f"=== ACCUMULATED SKEPTIC EVIDENCE ===\n{skeptic_history}"
            )
        )
    ]

    evaluation = await _invoke_judge_with_fallback(messages, structured=True)

    if not isinstance(evaluation, JudgeEvaluation):
        raise TypeError(f"Expected JudgeEvaluation, got {type(evaluation).__name__}")  
    # : JudgeEvaluation = await structured_judge.ainvoke(messages)

    return {
        "iteration": iteration,
        "verdict": evaluation.verdict,
        "confidence": evaluation.confidence,
        "evidence_sufficient": evaluation.evidence_sufficient,
        "missing_info_query": evaluation.missing_info_query,
        "rationale": evaluation.rationale,
    }

def refine_queries_node(state: FactCheckState) -> dict:
    """
    Loop transition node: increments the iteration counter and sets search_focus
    to the Judge's missing_info_query before fanning back out to Proponent & Skeptic.
    """

    next_iteration = state.get("iteration", 1) + 1
    refined_focus = state.get("missing_info_query", "").strip()

    return {
        "iteration": next_iteration,
        "search_focus": refined_focus,
    }

async def human_review_node(state: FactCheckState) -> dict:
    # """
    # Human-in-the-Loop (HITL) checkpoint node.
    # In graph.py, compile(..., interrupt_before=['human_review']) pauses execution right
    # before this node runs so a human editor can inspect state and inject overrides.
    # """
    # return {
    #     "human_reviewed": True,
    # }
    """
    Human-in-the-Loop (HITL) reconciliation node.
    Runs AFTER the user resumes from interrupt_before=["human_review"].
    If the human editor provided an override note, updates the rationale so the
    final report narrative matches the human decision.
    """
    editor_note = (state.get("editor_override_note") or "").strip()
    verdict = state.get("verdict", "UNVERIFIABLE")
    original_rationale = state.get("rationale", "")

    # If the editor left a custom note, reconcile the rationale with their ruling
    if editor_note and editor_note != "Approved without modification by CLI reviewer.":
        # llm = _build_llm(settings.judge_model, temperature=0.0)
        messages = [
            SystemMessage(
                content=(
                    "You are updating a fact-check report after a Senior Human Editor reviewed it. "
                    "Write a concise, neutral 2-3 sentence synthesis reflecting the final verdict "
                    "and incorporating the Human Editor's review note while noting what the automated "
                    "search found."
                )
            ),
            HumanMessage(
                content=(
                    f"Claim: {state['claim']}\n"
                    f"Final Verdict: {verdict}\n"
                    f"Human Editor Note: {editor_note}\n"
                    f"Original Automated Rationale: {original_rationale}"
                )
            ),
        ]
        # response = await llm.ainvoke(messages)
        
        response = await _invoke_judge_with_fallback(messages, structured=False)
        if not isinstance(response, BaseMessage):
            raise TypeError(f"Expected BaseMessage, got {type(response).__name__}")
        
        return {
            "human_reviewed": True,
            "rationale": response.content,
        }

    return {
        "human_reviewed": True,
    }

def format_report_node(state: FactCheckState) -> dict:
    """
    Final deterministic formatting node producing a clean, auditable Markdown deliverable.
    """

    verdict = state.get("verdict", "UNVERIFIABLE")
    confidence = state.get("confidence", 0.0)
    rationale = state.get("rationale", "No rationale generated.")
    iteration = state.get("iteration", 1)
    human_reviewed = state.get("human_reviewed", False)
    editor_note = state.get("editor_override_note")

    proponent_section = "\n\n".join(state.get("proponent_notes", []))
    skeptic_section = "\n\n".join(state.get("skeptic_notes", []))

    review_badge = (
        f"Verified by Human Editor ({editor_note})"
        if human_reviewed and editor_note
        else ("Approved bu Human Editor" if human_reviewed else "Automated High-Confidence Verdict.")
    )

    report = (
        f"# Fact-Check Verification Report\n\n"
        f"**Claim:** {state['claim']}\n"
        f"**Verdict:** `{verdict}`\n"
        f"**Confidence Score:** `{confidence:.2f}`\n"
        f"**Research Rounds:** `{iteration}`\n"
        f"**Governance Status:** {review_badge}\n\n"
        f"## Judge Synthesis\n{rationale}\n\n"
        f"## Supporting Evidence (Proponent)\n{proponent_section}\n\n"
        f"## Counter-Evidence & Context (Skeptic)\n{skeptic_section}\n"
    )

    return {"final_report": report}

