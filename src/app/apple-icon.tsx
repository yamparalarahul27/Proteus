import { ImageResponse } from "next/og";

// The home-screen icon: the favicon's mark on the brand purple, full bleed,
// since iOS rounds the corners itself. The view box puts the point equally
// far from the triangle's corners (200, 242) at the centre, at 112 of 180px.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const MARK =
  "M200 18 395.72 357H4.28ZM200 109.64 315.17 309.11H84.83ZM200 18V109.64M395.72 357 315.17 309.11M4.28 357 84.83 309.11";

export default function AppleIcon() {
  const box = (400 / 112) * 180;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(180deg, #4a24c4 0%, #26106a 100%)",
        }}
      >
        <svg width="180" height="180" viewBox={`${200 - box / 2} ${242 - box / 2} ${box} ${box}`}>
          <path d={MARK} fill="none" stroke="#fff" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    ),
    size,
  );
}
