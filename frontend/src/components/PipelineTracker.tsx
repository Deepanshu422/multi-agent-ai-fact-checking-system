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
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    barClass: "bg-emerald-500",
  },
  MOSTLY_TRUE: {
    label: "Mostly True",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
    barClass: "bg-sky-500",
  },
  MISLEADING_CONTEXT: {
    label: "Misleading Context",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    barClass: "bg-amber-500",
  },
  VERIFIED_FALSE: {
    label: "Verified False",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
    barClass: "bg-rose-500",
  },
  UNVERIFIABLE: {
    label: "Unverifiable",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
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

  const visibleSteps = PIPELINE_STEPS.filter((step) => {
    if (!step.optional) {
      return true;
    }
    if (step.id === "human_review" && phase === "awaiting_human_review") {
      return true;
    }
    return completedSet.has(step.id);
  });

  return (
    <div className="space-y-6">
      {/* 1. Live Execution Stepper & Metadata Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-400">
              <Hash className="h-3.5 w-3.5 text-slate-400" />
              {threadId}
            </span>
            <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              Round {iteration} of {maxIterations}
            </span>
          </div>

          {/* Live Lifecycle Pill */}
          <div>
            {phase === "streaming" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Investigating Live...
              </span>
            )}
            {phase === "awaiting_human_review" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                <UserCheck className="h-3.5 w-3.5" />
                Paused: Human Review Required
              </span>
            )}
            {phase === "completed" && (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verification Complete
              </span>
            )}
          </div>
        </div>

        {/* Node Pipeline Pills */}
        <div className="flex flex-wrap gap-2">
          {visibleSteps.map((step) => {
            const status = getStepStatus(step);
            return (
              <div
                key={step.id}
                className={`flex min-w-[140px] flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  status === "completed"
                    ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                    : status === "running"
                      ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                      : status === "paused"
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                {status === "completed" && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                )}
                {status === "running" && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
                )}
                {status === "paused" && (
                  <UserCheck className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                {(status === "pending" || status === "skipped") && (
                  <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                )}
                <span className="truncate">{step.label}</span>
              </div>
            );
          })}
        </div>

        {/* Active Query Refinement Banner (shown when Judge triggers a follow-up round) */}
        {state.search_focus && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <span className="font-semibold">Targeted Follow-Up Focus: </span>
              <span>{state.search_focus}</span>
            </div>
          </div>
        )}
      </section>

      {/* 2. Judge Verdict & Confidence Banner (Appears once Judge evaluates) */}
      {state.verdict && verdictMeta && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                <Scale className="h-5 w-5 text-indigo-600" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Presiding Judge Ruling
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <span
                    className={`rounded-lg border px-3 py-1 text-sm font-bold tracking-wide ${verdictMeta.badgeClass}`}
                  >
                    {verdictMeta.label}
                  </span>
                  {state.human_reviewed && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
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
                <span className="font-medium text-slate-500">Confidence Score</span>
                <span className="font-mono font-bold text-slate-900">
                  {confidencePercent}% ({confidence.toFixed(2)})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${verdictMeta.barClass}`}
                  style={{ width: `${confidencePercent}%` }}
                />
              </div>
            </div>
          </div>

          {state.rationale && (
            <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
              {state.rationale}
            </p>
          )}

          {state.editor_override_note && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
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
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Proponent Evidence ({proponentNotes.length}{" "}
                {proponentNotes.length === 1 ? "Round" : "Rounds"})
              </h3>
            </div>

            {proponentNotes.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                Gathering supporting primary sources...
              </div>
            ) : (
              <div className="space-y-3">
                {proponentNotes.map((note, idx) => (
                  <article
                    key={`proponent-${idx}`}
                    className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-700"
                  >
                    {note}
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Skeptic Counter-Evidence */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShieldAlert className="h-5 w-5 text-rose-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Skeptic Counter-Evidence ({skepticNotes.length}{" "}
                {skepticNotes.length === 1 ? "Round" : "Rounds"})
              </h3>
            </div>

            {skepticNotes.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-rose-600" />
                Searching for rebuttals, missing context &amp; edge cases...
              </div>
            ) : (
              <div className="space-y-3">
                {skepticNotes.map((note, idx) => (
                  <article
                    key={`skeptic-${idx}`}
                    className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-700"
                  >
                    {note}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. Final Compiled Auditable Report (Collapsed by default to avoid duplicating cards above) */}
      {state.final_report && (
        <details className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-slate-900">
            <span className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-600" />
              Final Auditable Verification Report
            </span>
            <span className="text-xs font-medium text-slate-500 group-open:hidden">
              Show raw Markdown
            </span>
            <span className="hidden text-xs font-medium text-slate-500 group-open:inline">
              Hide raw Markdown
            </span>
          </summary>
          <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
            {state.final_report}
          </pre>
        </details>
      )}
    </div>
  );
}