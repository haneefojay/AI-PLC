import { DownloadIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { saveFile } from "@/lib/api/exports";
import { type Distribution, type Estimate, quantiles } from "./metrics";

export function CsvButton({
  label,
  filename,
  content,
}: {
  label: string;
  filename: string;
  content: () => string;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => saveFile(new Blob([content()], { type: "text/csv;charset=utf-8" }), filename)}
    >
      <DownloadIcon aria-hidden="true" />
      {label}
    </Button>
  );
}

type FigureProps = {
  title: string;
  context: string;
  filename: string;
  height: number;
  children: ReactNode;
};

/** The same SVG is the downloadable figure. Keep all geometry and labels independent of CSS. */
function Figure({ title, context, filename, height, children }: FigureProps) {
  const svg = useRef<SVGSVGElement>(null);
  function download() {
    const copy = svg.current!.cloneNode(true) as SVGSVGElement;
    copy.removeAttribute("aria-hidden");
    copy.removeAttribute("style");
    copy.setAttribute("role", "img");
    copy.setAttribute("width", "760");
    copy.setAttribute("height", String(height));
    saveFile(
      new Blob([new XMLSerializer().serializeToString(copy)], {
        type: "image/svg+xml;charset=utf-8",
      }),
      filename + ".svg",
    );
  }
  return (
    <figure className="min-w-0">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={download}
          aria-label={`Download ${title} as SVG`}
        >
          <DownloadIcon aria-hidden="true" />
          SVG
        </Button>
      </div>
      <div className="overflow-x-auto" role="region" aria-label={title} tabIndex={0}>
        <svg
          ref={svg}
          aria-hidden="true"
          viewBox={`0 0 760 ${height}`}
          style={{ width: "100%", minWidth: 620, maxWidth: 900 }}
          fontFamily="Atkinson Hyperlegible Next, sans-serif"
          fontSize="14"
          fill="currentColor"
        >
          <title>
            {title} · {context}
          </title>
          <text x="8" y="19" fontSize="17" fontWeight="600">
            {title}
          </text>
          <text
            x="8"
            y="40"
            {...(context.length > 90 ? { textLength: 740, lengthAdjust: "spacingAndGlyphs" } : {})}
          >
            {context}
          </text>
          {children}
        </svg>
      </div>
    </figure>
  );
}

type Point = { estimate?: Estimate; label: string };
export type RateRow = { name: string; held_out: Point; visible: Point };

function Mark({
  x,
  y,
  point,
  filled,
}: {
  x: (v: number) => number;
  y: number;
  point: Point;
  filled: boolean;
}) {
  const e = point.estimate;
  return (
    <g transform={`translate(0 ${y})`}>
      {e && (
        <>
          {e.low != null && e.high != null && (
            <path
              d={`M${x(e.low)} -5v10m0 -5H${x(e.high)}m0 -5v10`}
              stroke="currentColor"
              strokeWidth="1.7"
              fill="none"
            />
          )}
          {filled ? (
            <circle cx={x(e.value)} r={5} />
          ) : (
            <rect
              x={x(e.value) - 5}
              y={-5}
              width={10}
              height={10}
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            />
          )}
        </>
      )}
      <text x="748" y={5} textAnchor="end" fontFamily="monospace">
        {point.label}
      </text>
    </g>
  );
}

/** Pass rates use 0–100. Matched differences have a centred zero and can exceed 100 pp. */
export function ComparisonChart({
  rows,
  context,
  filename,
  matched = false,
}: {
  rows: RateRow[];
  context: string;
  filename: string;
  matched?: boolean;
}) {
  const bounds = rows.flatMap((row) =>
    [row.held_out, row.visible].flatMap(({ estimate: e }) => [e?.value, e?.low, e?.high]),
  );
  const max = matched
    ? Math.max(10, ...bounds.map((n) => Math.ceil(Math.abs(n ?? 0) / 10) * 10))
    : 100;
  const min = matched ? -max : 0;
  const x = (v: number) => 225 + ((v - min) / (max - min)) * 335;
  const height = 106 + rows.length * 54;
  return (
    <Figure
      title={matched ? "Matched change · right minus left (pp)" : "Pass rates by stage (%)"}
      context={context}
      filename={filename}
      height={height}
    >
      <circle cx={13} cy={62} r={5} />
      <text x={25} y={67}>
        Held out
      </text>
      <rect
        x={104}
        y={57}
        width={10}
        height={10}
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      />
      <text x={122} y={67}>
        Visible
      </text>
      <text x={225} y={67}>
        Whiskers show available 95% intervals
      </text>
      {[0, 1, 2, 3, 4].map((i) => {
        const value = min + ((max - min) * i) / 4;
        return (
          <g key={i} transform={`translate(${x(value)} 0)`}>
            <text y={90} textAnchor="middle">
              {value}
            </text>
            <path
              d={`M0 97V${height - 8}`}
              stroke="currentColor"
              strokeOpacity={value === 0 ? 0.65 : 0.2}
            />
          </g>
        );
      })}
      {rows.map((row, i) => (
        <g key={row.name} transform={`translate(0 ${124 + i * 54})`}>
          <text
            x={8}
            y={5}
            {...(row.name.length > 26 ? { textLength: 195, lengthAdjust: "spacingAndGlyphs" } : {})}
          >
            {row.name}
          </text>
          <Mark point={row.held_out} filled x={x} y={-10} />
          <Mark point={row.visible} filled={false} x={x} y={10} />
        </g>
      ))}
    </Figure>
  );
}

export type Spread = { name: string; unit: string; values: Distribution };

export function DistributionChart({
  rows,
  context,
  filename,
}: {
  rows: Spread[];
  context: string;
  filename: string;
}) {
  return (
    <Figure
      title="Effort per scored repeat"
      context={context}
      filename={filename}
      height={87 + rows.length * 69}
    >
      <text x={8} y={65}>
        Line = range · Box = middle half · Vertical mark = median · Each row uses its own scale
      </text>
      {rows.map(({ name, unit, values }, i) => {
        const { minimum, maximum, median, q1, q3 } = values;
        const x = (v: number) =>
          maximum === minimum ? 460 : 196 + (528 * (v - minimum)) / (maximum - minimum);
        return (
          <g key={name} transform={`translate(0 ${96 + i * 69})`}>
            <text x={8} y={5}>
              {name} ({unit})
            </text>
            <g fill="none" stroke="currentColor" strokeWidth={1.5}>
              <path d={`M${x(minimum)} -6v12m0 -6H${x(q1)}M${x(q3)} 0H${x(maximum)}m0 -6v12`} />
              <rect x={x(q1)} y={-10} width={x(q3) - x(q1)} height={20} />
              <path d={`M${x(median)} -13v26`} strokeWidth={3} />
            </g>
            {quantiles.map((q, j) => (
              <text
                key={q}
                x={165 + 129 * j}
                y={34}
                textAnchor="middle"
                fontFamily="monospace"
                fontSize={12}
              >
                {["Min", "Q1", "Median", "Q3", "Max"][j]} {formatQuantile(values[q], unit)}
              </text>
            ))}
          </g>
        );
      })}
    </Figure>
  );
}

export function formatQuantile(n: number, unit: string) {
  return String(Number(n.toFixed(unit === "USD" ? 6 : 3)));
}
