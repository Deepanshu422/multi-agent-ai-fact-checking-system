import { useId, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import type { FactCheckState, ResumeRequest, VerdictLabel } from "../types/factCheck";

interface HitlReviewModalProps {
    threadId: string;
    state: FactCheckState;
    isSubmitting: boolean;
    onResume: (payload: ResumeRequest) => Promise<void>;
}

const VERDICT_OPTIONS: { value: VerdictLabel; label: string}[] = [
  { value: "VERIFIED_TRUE", label: "Verified True" },
  { value: "MOSTLY_TRUE", label: "Mostly True" },
  { value: "MISLEADING_CONTEXT", label: "Misleading Context" },
  { value: "VERIFIED_FALSE", label: "Verified False" },
  { value: "UNVERIFIABLE", label: "Unverifiable" },
];

export function HitlReviewModal({
    threadId,
    state,
    isSubmitting,
    onResume,
}: HitlReviewModalProps) {

    // Empty string means "Keep the Judge's draft verdict as-is"
    const [selectedVerdict, setSelectedVerdict] = useState<VerdictLabel | "">("");
    const [editorNote, setEditorNote] = useState<string>("");

    const selectId = useId();
    const noteId = useId();


    async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        if (isSubmitting) {
            return;
        }

        await onResume({
            editor_note:
                editorNote.trim() || "Approved draft verdict after manual evidence review.",
            override_verdict: selectedVerdict === "" ? null: selectedVerdict,
        });
    }

    const draftConfidence = Math.round((state.confidence ?? 0) * 100);

    return (
    <section
      aria-label="Human-in-the-Loop Compliance Review"
      className="rounded-2xl border-2 border-amber-500/50 bg-slate-900/95 p-6 shadow-2xl shadow-amber-950/30"
    >
      {/* Header explaining why execution paused */}
      <div className="mb-5 flex items-start gap-3 border-b border-slate-800 pb-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15">
          <AlertTriangle className="h-5 w-5 text-amber-400" />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-amber-300">
              Human-in-the-Loop (HITL) Sign-Off Required
            </h2>
            <span className="rounded-md bg-slate-950 px-2 py-0.5 font-mono text-xs text-slate-400">
              {threadId}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Execution paused at <code className="text-amber-200">human_review</code> because
            the Judge&apos;s confidence score ({draftConfidence}%) fell below the automated
            approval threshold. Inspect the briefs below, then approve or override.
          </p>
        </div>
      </div>

      {/* Read-only snapshot of the Judge's draft ruling */}
      <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs">
        <div className="mb-1.5 flex items-center gap-2 font-semibold text-slate-200">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <span>Draft Verdict: {state.verdict ?? "UNVERIFIABLE"}</span>
        </div>
        <p className="leading-relaxed text-slate-400">
          {state.rationale ?? "No rationale provided."}
        </p>
      </div>

      {/* Interactive Reviewer Controls */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor={selectId}
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
          >
            Verdict Decision
          </label>
          <select
            id={selectId}
            disabled={isSubmitting}
            value={selectedVerdict}
            onChange={(e) => setSelectedVerdict(e.target.value as VerdictLabel | "")}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-amber-400 focus:outline-none disabled:opacity-60"
          >
            <option value="">
              Approve Draft Verdict ({state.verdict ?? "UNVERIFIABLE"})
            </option>
            {VERDICT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Override → {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={noteId}
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
          >
            Editor Audit Note
          </label>
          <textarea
            id={noteId}
            rows={2}
            disabled={isSubmitting}
            value={editorNote}
            onChange={(e) => setEditorNote(e.target.value)}
            placeholder="Explain why you approved or overrode the AI verdict (logged in final report)..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-950/40 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Resuming Checkpoint...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Approve &amp; Generate Final Report
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );

}