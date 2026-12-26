import type { BenchmarkSummary } from "@aiplc/ts-contracts";
import { ComparisonChart } from "./figures";
import { type PARTS, stageEstimate } from "./metrics";
import { rateWords, STAGE_WORDS } from "./words";

export function RateChart({ summary, context }: { summary: BenchmarkSummary; context: string }) {
  const rows = summary.stages.map((s) => {
    function point(part: (typeof PARTS)[number]) {
      return {
        estimate: stageEstimate(s[part], summary.statistics?.estimates[part][s.stage]),
        label: rateWords(s[part]),
      };
    }
    return {
      name: STAGE_WORDS[s.stage].name,
      held_out: point("held_out"),
      visible: point("visible"),
    };
  });
  return (
    <ComparisonChart
      rows={rows}
      context={context}
      filename={`benchmark-${summary.benchmark_id}-rates`}
    />
  );
}
