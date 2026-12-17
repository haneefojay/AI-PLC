/** "1.9 s" from milliseconds (one decimal, as the design shows compile times). */
export function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
}

/** "10:14:07": 24-hour local clock time of a result. */
export function formatClock(timestamp: number): string {
  const date = new Date(timestamp);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** "0.6 KiB", "58 KiB": sizes against the 64 KiB compile limit. */
export function formatKiB(bytes: number): string {
  const kib = bytes / 1024;
  return kib < 10 ? `${kib.toFixed(1)} KiB` : `${Math.round(kib)} KiB`;
}
