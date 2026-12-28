import dynamic from "next/dynamic";
import type { BenchmarkComparison, BenchmarkSummaryItem } from "@aiplc/ts-contracts";
import { useQuery } from "@tanstack/react-query";

import { ErrorState } from "@/components/domain/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { benchmarkComparisonQuery } from "@/lib/api/benchmark";
import { isApiError } from "@/lib/api/errors";

import { comparisonCsv } from "./csv";
const ComparisonChart = dynamic(() => import("./figures").then((m) => m.ComparisonChart), {
  loading: () => <p role="status">Loading chart…</p>,
});
import { CsvButton } from "./csv-button";
import { type Estimate, interval, metricLabel, PARTS, points, PRIMARY } from "./metrics";

type Pair = { left: BenchmarkSummaryItem; right: BenchmarkSummaryItem };

export function MatchedComparison({ left, right }: Pair) {
  const query = useQuery(benchmarkComparisonQuery(left.id, right.id));
  const status = isApiError(query.error) ? query.error.status : null;
  return (
    <section aria-label="Matched configurations" className="border-t bg-panel p-4">
      <h2 className="text-headline-md">Matched configurations</h2>
      {query.data ? (
        <MatchedResults left={left} right={right} data={query.data} />
      ) : query.isError ? (
        <ErrorState
          title={
            status === 409
              ? "These results cannot be matched. Choose another result."
              : status === 404
                ? "A publication is unavailable. Choose another result."
                : "Could not load the comparison"
          }
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.isPaused ? (
        <p role="status">Waiting for a connection to compare results.</p>
      ) : (
        <Skeleton className="mt-3 h-48" aria-label="Loading comparison" aria-busy="true" />
      )}
    </section>
  );
}

export function EstimateCell({ estimate, change }: { estimate?: Estimate; change: boolean }) {
  return (
    <TableCell className="text-right font-mono text-code-sm">
      {estimate ? (
        <>
          {change ? points(estimate.value) : `${estimate.value.toFixed(1)} %`}
          <div className="text-fg-muted">{interval(estimate)}</div>
        </>
      ) : (
        "—"
      )}
    </TableCell>
  );
}

function MatchedResults({ left, right, data }: Pair & { data: BenchmarkComparison }) {
  const d = data.difference;
  const metrics = Object.keys(d.held_out).sort(
    (a, b) => Number(b === PRIMARY) - Number(a === PRIMARY),
  );
  const rows = metrics.map((metric) => {
    function point(part: (typeof PARTS)[number]) {
      const estimate = d[part][metric];
      return { estimate, label: points(estimate.value) };
    }
    return { name: metricLabel(metric), held_out: point("held_out"), visible: point("visible") };
  });
  const stem = `comparison-${left.id}-${right.id}`;
  const a = `${left.provider} / ${left.model}`;
  const b = `${right.provider} / ${right.model}`;
  const counts = `${d.task_count} tasks · ${d.scored} matched repeats`;
  return (
    <>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3 text-body-md">
        <div className="min-w-0 wrap-anywhere">
          <p>
            <strong>Left</strong> {a} <span className="mx-2 text-fg-muted">·</span>{" "}
            <strong>Right</strong> {b}
          </p>
          <p className="text-fg-muted">
            {counts} · Right minus left in percentage points (pp). Only repeats scored by both
            configurations count.
          </p>
        </div>
        <CsvButton
          label="Comparison CSV"
          filename={stem + ".csv"}
          content={() => comparisonCsv(left, right, data)}
        />
      </div>
      <div className="mt-3 grid min-w-0 items-start gap-4 xl:grid-cols-2">
        <ComparisonChart
          rows={rows}
          matched
          context={`${b} minus ${a} · ${counts}`}
          filename={stem}
        />
        <div className="min-w-0">
          <p className="pb-2 text-body-sm text-fg-muted">
            Estimates with 95% confidence intervals below each value. Both columns use the matched
            sample.
          </p>
          <Table aria-label="Matched estimates">
            <TableHeader>
              <TableRow>
                <TableHead>Metric</TableHead>
                <TableHead>Scenarios</TableHead>
                {["Left", "Right", "Right − left"].map((label) => (
                  <TableHead key={label} className="text-right">
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics.flatMap((metric) =>
                PARTS.map((part) => (
                  <TableRow key={metric + part}>
                    <TableCell className="whitespace-normal">{metricLabel(metric)}</TableCell>
                    <TableCell>{part === "held_out" ? "Held out" : "Visible"}</TableCell>
                    <EstimateCell
                      estimate={data.left[part][metric]}
                      change={metric.includes("_minus_")}
                    />
                    <EstimateCell
                      estimate={data.right[part][metric]}
                      change={metric.includes("_minus_")}
                    />
                    <EstimateCell estimate={d[part][metric]} change />
                  </TableRow>
                )),
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </>
  );
}
