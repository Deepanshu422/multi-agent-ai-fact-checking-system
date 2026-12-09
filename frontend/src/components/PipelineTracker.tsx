import {
  CheckCircle2,
  Circle,
  Loader2,
  Scale,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  UserCheck,
  FileText,
  Hash,
} from "lucide-react";
import type {
  FactCheckState,
  GraphNodeName,
  VerdictLabel,
  VerificationSession,
} from "../types/factCheck";

type ActivePhase = Extract<
  VerificationSession["phase"],
  "streaming" | "awaiting_human_review" | "completed"
>;

interface PipelineTrackerProps {
  threadId: string;
  phase: ActivePhase;
  completedNodes: GraphNodeName[];
  state: FactCheckState;
}

interface NodeStepMeta {
  id: GraphNodeName;
  label: string;
  optional?: boolean;
}

const PIPELINE_STEPS: NodeStepMeta[] = [
  { id: "proponent", label: "Proponent Research" },
  { id: "skeptic", label: "Skeptic Research" },
  { id: "judge", label: "Judge Evaluation" },
  { id: "refine_queries", label: "Query Refinement", optional: true },
  { id: "human_review", label: "Human Review (HITL)", optional: true },
  { id: "format_report", label: "Final Report" },
];

// Exhaustive map: TypeScript enforces styling for every VerdictLabel
const VERDICT_STYLES: Record<
  VerdictLabel,
  { label: string; badgeClass: string; barClass: string }
> = {
  VERIFIED_TRUE: {
    label: "Verified True",
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    barClass: "bg-emerald-400",
  },
  MOSTLY_TRUE: {
    label: "Mostly True",
    badgeClass: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    barClass: "bg-cyan-400",
  },
  MISLEADING_CONTEXT: {
    label: "Misleading Context",
    badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    barClass: "bg-amber-400",
  },
  VERIFIED_FALSE: {
    label: "Verified False",
    badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    barClass: "bg-rose-500",
  },
  UNVERIFIABLE: {
    label: "Unverifiable",
    badgeClass: "border-slate-500/40 bg-slate-500/15 text-slate-300",
    barClass: "bg-slate-400",
  },
};

export function PipelineTracker({
  threadId,
  phase,
  completedNodes,
  state,
}: PipelineTrackerProps) {
  // Derived values computed directly during render (no extra state/effects needed)
  const completedSet = new Set<GraphNodeName>(completedNodes);
  const iteration = state.iteration ?? 1;
  const maxIterations = state.max_iterations ?? 2;
  const confidence = state.confidence ?? 0;
  const confidencePercent = Math.round(confidence * 100);
  const verdictMeta = state.verdict ? VERDICT_STYLES[state.verdict] : null;

  const proponentNotes = state.proponent_notes ?? [];
  const skepticNotes = state.skeptic_notes ?? [];

  function getStepStatus(
    step: NodeStepMeta
  ): "completed" | "running" | "paused" | "skipped" | "pending" {
    if (completedSet.has(step.id)) {
      return "completed";
    }
    if (step.id === "human_review" && phase === "awaiting_human_review") {
      return "paused";
    }
    if (phase === "completed" && step.optional) {
      return "skipped";
    }
    if (phase === "streaming") {
      // Initial parallel nodes run first before judge
      if (
        (step.id === "proponent" || step.id === "skeptic") &&
        !completedSet.has(step.id)
      ) {
        return "running";
      }
      if (
        step.id === "judge" &&
        completedSet.has("proponent") &&
        completedSet.has("skeptic")
      ) {
        return "running";
      }
    }
    return "pending";
  }

  return (
    <div className="space-y-6">
      {/* 1. Live Execution Stepper & Metadata Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-cyan-300">
              <Hash className="h-3.5 w-3.5 text-slate-400" />
              {threadId}
            </span>
            <span className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-xs font-medium text-slate-300">
              Round {iteration} of {maxIterations}
            </span>
          </div>

          {/* Live Lifecycle Pill */}
          <div>
            {phase === "streaming" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Investigating Live...
              </span>
            )}
            {phase === "awaiting_human_review" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                <UserCheck className="h-3.5 w-3.5" />
                Paused: Human Review Required
              </span>
            )}
            {phase === "completed" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verification Complete
              </span>
            )}
          </div>
        </div>

        {/* Node Pipeline Pills */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {PIPELINE_STEPS.map((step) => {
            const status = getStepStatus(step);
            return (
              <div
                key={step.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition ${
                  status === "completed"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : status === "running"
                      ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
                      : status === "paused"
                        ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                        : status === "skipped"
                          ? "border-slate-800/70 bg-slate-950/40 text-slate-600"
                          : "border-slate-800 bg-slate-950/80 text-slate-400"
                }`}
              >
                {status === "completed" && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                )}
                {status === "running" && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-cyan-400" />
                )}
                {status === "paused" && (
                  <UserCheck className="h-4 w-4 shrink-0 text-amber-400" />
                )}
                {(status === "pending" || status === "skipped") && (
                  <Circle className="h-4 w-4 shrink-0 opacity-50" />
                )}
                <span className="truncate">{step.label}</span>
              </div>
            );
          })}
        </div>

        {/* Active Query Refinement Banner (shown when Judge triggers a follow-up round) */}
        {state.search_focus && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-cyan-500/30 bg-cyan-950/30 px-4 py-3 text-xs text-cyan-200">
            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <div>
              <span className="font-semibold">Targeted Follow-Up Focus: </span>
              <span>{state.search_focus}</span>
            </div>
          </div>
        )}
      </section>

      {/* 2. Judge Verdict & Confidence Banner (Appears once Judge evaluates) */}
      {state.verdict && verdictMeta && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-950">
                <Scale className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  Presiding Judge Ruling
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <span
                    className={`rounded-lg border px-3 py-1 text-sm font-bold tracking-wide ${verdictMeta.badgeClass}`}
                  >
                    {verdictMeta.label}
                  </span>
                  {state.human_reviewed && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                      <UserCheck className="h-3.5 w-3.5" />
                      Human Verified
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Confidence Meter */}
            <div className="w-full sm:w-56">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-400">Confidence Score</span>
                <span className="font-mono font-bold text-slate-100">
                  {confidencePercent}% ({confidence.toFixed(2)})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${verdictMeta.barClass}`}
                  style={{ width: `${confidencePercent}%` }}
                />
              </div>
            </div>
          </div>

          {state.rationale && (
            <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm leading-relaxed text-slate-200">
              {state.rationale}
            </p>
          )}

          {state.editor_override_note && (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <span className="font-semibold">Human Editor Audit Note: </span>
              {state.editor_override_note}
            </div>
          )}
        </section>
      )}

      {/* 3. Side-by-Side Adversarial Research Briefs */}
      {(proponentNotes.length > 0 || skepticNotes.length > 0 || phase === "streaming") && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left Column: Proponent Evidence */}
          <div className="rounded-2xl border border-emerald-900/50 bg-slate-900/70 p-5">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-800 pb-3">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <h3 className="text-sm font-semibold text-emerald-300">
                Proponent Evidence ({proponentNotes.length}{" "}
                {proponentNotes.length === 1 ? "Round" : "Rounds"})
              </h3>
            </div>

            {proponentNotes.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                Gathering supporting primary sources...
              </div>
            ) : (
              <div className="space-y-3">
                {proponentNotes.map((note, idx) => (
                  <article
                    key={`proponent-${idx}`}
                    className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs leading-relaxed text-slate-200"
                  >
                    {note}
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Skeptic Counter-Evidence */}
          <div className="rounded-2xl border border-rose-900/50 bg-slate-900/70 p-5">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-800 pb-3">
              <ShieldAlert className="h-5 w-5 text-rose-400" />
              <h3 className="text-sm font-semibold text-rose-300">
                Skeptic Counter-Evidence ({skepticNotes.length}{" "}
                {skepticNotes.length === 1 ? "Round" : "Rounds"})
              </h3>
            </div>

            {skepticNotes.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-rose-400" />
                Searching for rebuttals, missing context &amp; edge cases...
              </div>
            ) : (
              <div className="space-y-3">
                {skepticNotes.map((note, idx) => (
                  <article
                    key={`skeptic-${idx}`}
                    className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs leading-relaxed text-slate-200"
                  >
                    {note}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. Final Compiled Auditable Report */}
      {state.final_report && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl">
          <div className="mb-3 flex items-center gap-2 border-b border-slate-800 pb-3">
            <FileText className="h-5 w-5 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Final Auditable Verification Report
            </h3>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
            {state.final_report}
          </pre>
        </section>
      )}
    </div>
  );
}