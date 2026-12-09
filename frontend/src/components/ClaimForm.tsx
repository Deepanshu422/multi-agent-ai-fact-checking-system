import { useId, useState } from "react";
import { Search, Square, Sparkles, SlidersHorizontal } from "lucide-react";
import type { FactCheckRequest } from "../types/factCheck";


interface ClaimFormProps {
  // True while SSE investigation stream is active
  isStreaming: boolean;
  // Dispatched to App.tsx when the user submits a valid claim
  onSubmit: (payload: FactCheckRequest) => void;
  // Dispatched to App.tsx when user wants to abort the SSE stream
  onCancel: () => void;
}

interface SampleClaim {
  label: string;
  badge: string;
  text: string;
}

const SAMPLE_CLAIMS: SampleClaim[] = [
  {
    label: "Renewable Energy Milestone",
    badge: "Statistical Check",
    text: "India's renewable energy capacity crossed 200 GW in 2024, accounting for over 45% of total installed electricity generation capacity.",
  },
  {
    label: "Great Wall Myth",
    badge: "Common Myth",
    text: "The Great Wall of China is clearly visible from the surface of the Moon with the naked eye.",
  },
  {
    label: "Medical Miracle Claim",
    badge: "Triggers HITL / Nuance",
    text: "Drinking four cups of black coffee every morning completely cures Type 2 diabetes within six weeks.",
  },
];

export function ClaimForm({ isStreaming, onSubmit, onCancel }: ClaimFormProps) {
  const [claim, setClaim] = useState<string>("");
  const [maxIterations, setMaxIterations] = useState<number>(2);

  // unique accessible Ids for screen-reader label association
  const textareaId = useId();
  const hintId = useId();
  const selectId = useId();

  const trimmedClaim = claim.trim();
  const isValid = trimmedClaim.length >= 5 && trimmedClaim.length <= 2000;

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValid || isStreaming) {
      return;
    }

    onSubmit({
      claim: trimmedClaim,
      max_iterations: maxIterations,
    });
  }

  return (

    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl backdrop-blur">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Submit Claim for Adversarial Verification
          </h2>
          <p className="text-sm text-slate-400">
            Proponent &amp; Skeptic agents gather parallel evidence before the Judge scores confidence.
          </p>
        </div>


        {/* One-click sample claims for rapid interview demos */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
            Try sample:
          </span>
          {SAMPLE_CLAIMS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              disabled={isStreaming}
              onClick={() => setClaim(sample.text)}
              className="rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor={textareaId}
            className="mb-1.5 block text-sm font-medium text-slate-300"
          >
            Factual Statement or Vendor Claim
          </label>
          <textarea
            id={textareaId}
            aria-describedby={hintId}
            rows={3}
            disabled={isStreaming}
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            placeholder="Enter a factual claim, news headline, or due-diligence assertion (min 5 characters)..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 placeholder-slate-500 transition focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <div
            id={hintId}
            className="mt-1.5 flex items-center justify-between text-xs text-slate-400"
          >
            <span>
              {trimmedClaim.length > 0 && trimmedClaim.length < 5
                ? "Enter at least 5 characters to enable verification."
                : "Tip: Specific claims with dates, entities, or metrics produce sharper citations."}
            </span>
            <span
              className={
                claim.length > 1900 ? "font-medium text-amber-400" : "text-slate-500"
              }
            >
              {claim.length} / 2000
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          {/* Iteration Budget Control */}
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <label htmlFor={selectId} className="text-xs font-medium text-slate-300">
              Max Research Cycles:
            </label>
            <select
              id={selectId}
              disabled={isStreaming}
              value={maxIterations}
              onChange={(e) => setMaxIterations(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-cyan-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value={1}>1 Round (Fast Single Pass)</option>
              <option value={2}>2 Rounds (Standard Self-Correction)</option>
              <option value={3}>3 Rounds (Deep Investigation)</option>
            </select>
          </div>

          {/* Primary Action Button: Morphs between Submit and Cancel */}
          {isStreaming ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-950/50 transition hover:bg-rose-500"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop Investigation
            </button>
          ) : (
            <button
              type="submit"
              disabled={!isValid}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 disabled:shadow-none"
            >
              <Search className="h-4 w-4" />
              Verify Claim
            </button>
          )}
        </div>

      </form>

    </section>

  )

}