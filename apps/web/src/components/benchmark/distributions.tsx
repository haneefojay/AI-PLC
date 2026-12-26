import type { BenchmarkSummary } from "@aiplc/ts-contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { DistributionChart, formatQuantile } from "./figures";
import { distributions, quantiles } from "./metrics";

export function Distributions({
  summary,
  context,
}: {
  summary: BenchmarkSummary;
  context: string;
}) {
  const rows = distributions.flatMap(([key, name, unit]) => {
    const values = summary.statistics?.distributions[key];
    return values ? [{ name, unit, values }] : [];
  });
  if (!rows.length)
    return (
      <p className="px-4 text-body-md text-fg-muted">
        Distributions are unavailable for this result.
      </p>
    );
  return (
    <div className="grid items-center gap-5 px-4 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <DistributionChart
        rows={rows}
        context={context}
        filename={`benchmark-${summary.benchmark_id}-effort`}
      />
      <div className="min-w-0">
        <p className="mb-2 text-body-sm text-fg-muted">
          Agent time includes simulation. Each scored repeat contributes once. Dropped attempts only
          count towards total spend.
        </p>
        <Table aria-label="Distributions per scored repeat">
          <TableHeader>
            <TableRow>
              <TableHead>Measure</TableHead>
              {["Min", "Q1", "Median", "Q3", "Max"].map((q) => (
                <TableHead key={q} className="text-right">
                  {q}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ name, unit, values }) => (
              <TableRow key={name}>
                <TableCell>
                  {name} ({unit})
                </TableCell>
                {quantiles.map((q) => (
                  <TableCell key={q} className="text-right font-mono text-code-sm">
                    {formatQuantile(values[q], unit)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
