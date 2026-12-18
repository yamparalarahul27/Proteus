import type { Metadata } from "next";
import {
  Geist,
  Geist_Mono,
  IBM_Plex_Mono,
  Instrument_Sans,
} from "next/font/google";
import { DevFeedback } from "@/components/DevFeedback";
import { InlineScript } from "@/components/InlineScript";
import { INTRO_SCRIPT } from "@/lib/lab/intro";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
// Proteus: a sharp grotesk for interface text, a mono for every number.
const ui = Instrument_Sans({ subsets: ["latin"], variable: "--font-ui" });
const num = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-num",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://proteus.defitriangle.xyz"),
  title: "Proteus",
  description:
    "Screen trending Solana tokens for safety, test trading rules after real costs, and check every day's record on Solana.",
  openGraph: { type: "website", siteName: "Proteus", url: "./" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable} ${ui.variable} ${num.variable}`}
      // INTRO_SCRIPT may mark <html> before React hydrates it.
      suppressHydrationWarning
    >
      <head>
        {/* Runs while the HTML is parsed, before the first paint (Next guide:
            "Preventing flash before hydration", Themes). next/script's
            beforeInteractive waits for the runtime, which is too late here. */}
        <InlineScript html={INTRO_SCRIPT} />
      </head>
      <body>
        {children}
        <DevFeedback />
      </body>
    </html>
  );
}
