import { useRef, useState } from "react";
import { Scale, AlertCircle, RotateCcw } from "lucide-react";
import { ApiClientError, resumeHumanReview, streamFactCheck } from "./api/client";
import { ClaimForm } from "./components/ClaimForm";
import { HitlReviewModal } from "./components/HitlReviewModal";
import { PipelineTracker } from "./components/PipelineTracker";
import type {
  FactCheckRequest,
  FactCheckState,
  GraphNodeName,
  ResumeRequest,
  SseStreamEvent,
  VerificationSession,
} from "./types/factCheck";

export default function App() {

  // Discriminated union holding the entire lifecycle of the current investigation
  const [session, setSession] = useState<VerificationSession>({ phase: "idle" });

  // Loading flag specifically for the POST /resume HITL submission
  const [isResumingHitl, setIsResumingHitl] = useState<boolean>(false);

  // Mutable reference holding the active AbortController without triggering re-renders
  const abortControllerRef = useRef<AbortController | null>(null);

  function mergeNodeUpdate(
    prevState: FactCheckState,
    update: Partial<FactCheckState>
  ): FactCheckState {
    return {
      ...prevState,
      ...update,
      // Mirror LangGraph's operator.add reducer so Round 2 appends instead of overwriting Round 1
      proponent_notes: [
        ...(prevState.proponent_notes ?? []),
        ...(update.proponent_notes ?? []),
      ],
      skeptic_notes: [
        ...(prevState.skeptic_notes ?? []),
        ...(update.skeptic_notes ?? []),
      ],
    };
  }

  async function handleStartVerification(payload: FactCheckRequest) {
    // Cancel any leftover stream before starting a new one
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setSession({
      phase: "streaming",
      threadId: "initializing...",
      claim: payload.claim,
      completedNodes: [],
      state: {
        claim: payload.claim,
        max_iterations: payload.max_iterations ?? 2,
        iteration: 1,
      },
    });

    try {
      await streamFactCheck(
        payload,
        (event: SseStreamEvent) => {
          setSession((prev) => {
            switch (event.event) {
              case "session_started":
                return {
                  phase: "streaming",
                  threadId: event.data.thread_id,
                  claim: event.data.claim,
                  completedNodes: [],
                  state:
                    prev.phase === "streaming"
                      ? prev.state
                      : { claim: event.data.claim },
                };

              case "node_update": {
                if (prev.phase !== "streaming") return prev;
                const nextCompleted: GraphNodeName[] = prev.completedNodes.includes(
                  event.data.node
                )
                  ? prev.completedNodes
                  : [...prev.completedNodes, event.data.node];

                return {
                  ...prev,
                  completedNodes: nextCompleted,
                  state: mergeNodeUpdate(prev.state, event.data.update),
                };
              }

              case "hitl_required":
                return {
                  phase: "awaiting_human_review",
                  threadId: event.data.thread_id,
                  completedNodes:
                    prev.phase === "streaming" ? prev.completedNodes : [],
                  state: event.data.state,
                };

              case "completed":
                return {
                  phase: "completed",
                  threadId: event.data.thread_id,
                  completedNodes:
                    prev.phase === "streaming"
                      ? [...prev.completedNodes, "format_report"]
                      : ["format_report"],
                  state: event.data.state,
                };

              case "error":
                return {
                  phase: "error",
                  threadId: event.data.thread_id,
                  message: event.data.detail,
                };
            }
          });
        },
        controller.signal
      );
    } catch (err) {
      // If the user clicked "Stop Investigation", reset cleanly instead of showing a crash banner
      if (err instanceof DOMException && err.name === "AbortError") {
        setSession({ phase: "idle" });
        return;
      }

      const message =
        err instanceof ApiClientError
          ? err.message
          : "Network error while streaming fact-check updates.";
      setSession({ phase: "error", message });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }

  function handleCancelStream() {
    abortControllerRef.current?.abort();
  }
  
  async function handleResumeHitl(payload: ResumeRequest) {
    if (session.phase !== "awaiting_human_review") {
      return;
    }

    setIsResumingHitl(true);
    try {
      const response = await resumeHumanReview(session.threadId, payload);
      setSession({
        phase: "completed",
        threadId: response.thread_id,
        completedNodes: [
          ...session.completedNodes,
          "human_review",
          "format_report",
        ],
        state: response.state,
      });
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : "Failed to resume human-in-the-loop review.";
      setSession({
        phase: "error",
        threadId: session.threadId,
        message,
      });
    } finally {
      setIsResumingHitl(false);
    }
  }


  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation Header */}
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50">
              <Scale className="h-4 w-4 text-indigo-600" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
                Adversarial Fact-Checker &amp; Due Diligence Engine
              </h1>
              <p className="text-xs text-slate-500">
                Multi-agent adversarial verification with human-in-the-loop review
              </p>
            </div>
          </div>

          {session.phase !== "idle" && session.phase !== "streaming" && (
            <button
              type="button"
              onClick={() => setSession({ phase: "idle" })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New Investigation
            </button>
          )}
        </div>
      </header>

      {/* Main Dashboard Workspace */}
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        {/* 1. Intake Form */}
        <ClaimForm
          isStreaming={session.phase === "streaming"}
          onSubmit={handleStartVerification}
          onCancel={handleCancelStream}
        />

        {/* 2. Error Banner (Shown only in "error" phase) */}
        {session.phase === "error" && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold text-rose-800">Investigation Interrupted</p>
              <p className="mt-0.5 text-xs text-rose-700">{session.message}</p>
            </div>
          </div>
        )}

        {/* 3. HITL Approval Modal (Shown only when graph pauses at human_review) */}
        {session.phase === "awaiting_human_review" && (
          <HitlReviewModal
            threadId={session.threadId}
            state={session.state}
            isSubmitting={isResumingHitl}
            onResume={handleResumeHitl}
          />
        )}

        {/* 4. Live Pipeline Stepper & Adversarial Briefs */}
        {(session.phase === "streaming" ||
          session.phase === "awaiting_human_review" ||
          session.phase === "completed") && (
          <PipelineTracker
            threadId={session.threadId}
            phase={session.phase}
            completedNodes={session.completedNodes}
            state={session.state}
          />
        )}
      </main>
    </div>
  );
}
