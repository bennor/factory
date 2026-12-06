import type { RunRecord } from "../../../agent/lib/factory/run-record.js";
import { pipelineProgress } from "../lib/work-items.js";

/**
 * Crisp 5-segment square geometric pipeline progress bar built strictly to
 * `https://vercel.com/design.md` (zero rounded tracks, monochrome + semantic
 * state ink only).
 */
export function PipelineBar({
  compact = false,
  run,
}: {
  readonly compact?: boolean;
  readonly run: RunRecord;
}) {
  const steps = pipelineProgress(run);
  const summary = steps.map((s) => `${s.label}: ${s.state}`).join(", ");

  return (
    <div
      aria-label={`Pipeline progress (${summary})`}
      className={
        compact ? "vbg-custom-pipeline-compact" : "vbg-custom-pipeline-full"
      }
      role="img"
    >
      {steps.map((step) => (
        <div className="vbg-custom-pipeline-cell" key={step.key}>
          <span
            className={`vbg-custom-pipeline-track vbg-custom-pipeline-${step.state}`}
          />
          {compact ? null : (
            <span
              className={`vbg-custom-pipeline-label vbg-custom-pipeline-label-${step.state}`}
            >
              {step.label}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
