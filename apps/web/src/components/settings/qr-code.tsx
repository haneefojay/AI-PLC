import { encode } from "uqr";

/**
 * A QR code drawn in the page (no external service sees the TOTP secret). Drawn with the light
 * theme's `fg` on `panel` in both themes, because scanners expect dark modules on a light ground
 * (design spec §12.8).
 */
export function QrCode({
  value,
  label,
  size = 176,
}: {
  value: string;
  label: string;
  size?: number;
}) {
  const qr = encode(value, { ecc: "M", border: 4 });
  let d = "";
  qr.data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) d += `M${x} ${y}h1v1h-1z`;
    });
  });
  return (
    <div className="light inline-block rounded-sm border border-border bg-panel">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        className="block fill-fg"
      >
        <path d={d} />
      </svg>
    </div>
  );
}
