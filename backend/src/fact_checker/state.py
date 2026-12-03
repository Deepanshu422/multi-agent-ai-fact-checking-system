import operator
from typing import Annotated, Literal, NotRequired, TypedDict
from pydantic import BaseModel, Field

# Reusable type alias for the 5 standardized fact-check verdicts

VerdictLabel = Literal[
    "VERIFIED_TRUE",
    "MOSTLY_TRUE",
    "MISLEADING_CONTEXT",
    "VERIFIED_FALSE",
    "UNVERIFIABLE"
]

class JudgeEvaluation(BaseModel):
    """
    Strict Pydantic v2 contract enforced on the Judge LLM via .with_structured_output().
    Guarantees deterministic routing and type-safe API responses. 
    """

    verdict: VerdictLabel = Field(description="Final classification weighing Proponent and Skeptic evidence.")
    confidence: float = Field(ge=0.0, le=1.0, description="Calibration score from 0.0 (pure guess) to 1.0 (airtight primary proof).")

    evidence_sufficient: bool = Field(
        description="Set to False ONLY if critical primary numbers or official context are missing and a targeted follow-up search round is needed."
        )

    missing_info_query: str = Field(
        default="",
        description="Targeted search angle for the next iteration when evidence_sufficient is False."
    )

    rationale: str = Field(description="Concise, neutral synthesis explaining why the evidence supports this verdict.")

class FactCheckState(TypedDict):
    """
    Shared state schema passed across every node and persisted at every LangGraph superstep.
    Fields without Annotated[..., reducer] use overwrite (last-write-wins) semantics.
    """
    