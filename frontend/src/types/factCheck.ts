/**
 * 1-to-1 TypeScript contracts mirroring backend/src/fact_checker/state.py and api.py.
 * Compile-time only: zero runtime bundle cost, full IDE autocomplete and exhaustive checks.
 */

//  Mirror of Python VerdictLabel Literal
export type VerdictLabel = 
| "VERIFIED_TRUE"
| "MOSTLY_TRUE"
| "MISLEADING_CONTEXT"
| "VERIFIED_FALSE"
| "UNVERIFIABLE";

// Exact node names registered in backend's graph.py
export type GraphNodeName = 
| "proponent" 
| "skeptic" 
| "judge" 
| "refine_queries" 
| "human_review" 
| "format_report";

// Mirror of backend's FactCheckState TypedDict
export interface FactCheckState {
    claim: string;
    max_iterations?: number;
    search_focus?: string;
    iteration?: number;

    // Accumulated research briefs across cyclic rounds
    proponent_notes?: string[];
    skeptic_notes?: string[];
    
    // Judge evaluation outputs
    verdict?: VerdictLabel;
    confidence?: number;
    evidence_sufficient?: boolean;
    missing_info_query?: string;
    rationale?: string;

    // HITL & final deliverable
    human_reviewed?: boolean;
    editor_override_note?: string | null;
    final_report?: string;
}

// =====================================================================
// HTTP Request & Response Contracts (Mirroring FastAPI Pydantic Models)
// =====================================================================

export interface FactCheckRequest {
    claim: string;
    max_iterations?: number;
    thread_id?: string;
}

export interface ResumeRequest {
    editor_note: string;
    override_verdict?: VerdictLabel | null;
}

export interface ThreadStatusResponse {
    thread_id: string;
    status: "COMPLETED" | "AWAITING_HUMAN_REVIEW" | "NOT_FOUND";
    next_nodes: string[];
    state: FactCheckState;
}

// =====================================================================
// Discriminated Union for Server-Sent Events (SSE) from /stream
// =====================================================================

export type SseStreamEvent = 
    | {
        event: "session_started";
        data: {
            thread_id: string;
            claim: string;
        };
      }
    | {
        event: "node_update";
        data: {
            thread_id: string;
            node: GraphNodeName;
            update: Partial<FactCheckState>;
        }
      }
    | {
        event: "hitl_required";
        data: {
            thread_id: string;
            status: "AWAITING_HUMAN_REVIEW";
            state: FactCheckState;
        }
      }
    | {
        event: "completed";
        data: {
            thread_id: string;
            status: "COMPLETED";
            state: FactCheckState;
        };
      }
    | {
        event: "error";
        data: {
            thread_id: string;
            detail: string;
        };
      };

// =====================================================================
// Discriminated Union for Frontend UI State Machine (No Impossible States)
// =====================================================================

export type VerificationSession =
  | { phase: "idle" }
  | {
      phase: "streaming";
      threadId: string;
      claim: string;
      completedNodes: GraphNodeName[];
      state: FactCheckState;
    }
  | {
      phase: "awaiting_human_review";
      threadId: string;
      completedNodes: GraphNodeName[];
      state: FactCheckState;
    }
  | {
      phase: "completed";
      threadId: string;
      completedNodes: GraphNodeName[];
      state: FactCheckState;
    }
  | {
      phase: "error";
      threadId?: string;
      message: string;
    };
