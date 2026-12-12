// The Long-Tail triangle as a loader: its own outline traces itself, then
// clears, over a faint copy of the whole mark. No hooks, so a route's
// loading.tsx can render it on the server.

/** The logo's outline, from public/brand/tokenedge.svg (a 400 × 400 box). */
const TRIANGLE =
  "M395.722 357L200 18L4.27832 357M395.722 357H4.27832M395.722 357L315.165 309.113M4.27832 357L84.8343 309.113M315.165 309.113L200 109.64L84.8343 309.113M315.165 309.113H84.8343M201.378 114.5V25M222.05 147.832V56.1908M270 309.113L357.5 357M105.973 272.5L25 321.109";

/**
 * The tracing triangle. `line` is the stroke width in CSS pixels at `size`,
 * so the mark stays legible from the dock's 18px up to the page's 56px.
 */
export function TriangleMark({
  size = 56,
  line = 2,
  className = "",
}: {
  size?: number;
  line?: number;
  className?: string;
}) {
  const stroke = (400 / size) * line;
  return (
    <svg
      className={`lt-tri ${className}`}
      width={size}
      height={size}
      viewBox="-20 -20 440 440"
      fill="none"
      aria-hidden
    >
      <path d={TRIANGLE} className="ghost" strokeWidth={stroke} />
      <path d={TRIANGLE} className="trace" strokeWidth={stroke} pathLength={1} />
    </svg>
  );
}

/** The page area while a page loads. Waits a moment, so a quick load shows nothing. */
export function PageLoader() {
  return (
    <div className="lt-page-loader" role="status">
      <TriangleMark />
      <span className="lt-sr">Loading the page</span>
    </div>
  );
}
