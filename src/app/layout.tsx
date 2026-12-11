import type { Metadata } from "next";
import {
  Geist,
  Geist_Mono,
  IBM_Plex_Mono,
  Instrument_Sans,
} from "next/font/google";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
// Long-Tail Lab: a sharp grotesk for interface text, a mono for every number.
const ui = Instrument_Sans({ subsets: ["latin"], variable: "--font-ui" });
const num = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-num",
});

export const metadata: Metadata = {
  title: "Long-Tail Lab",
  description:
    "Screen trending Solana tokens for safety, test trading rules after real costs, and check every day's record on Solana.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable} ${ui.variable} ${num.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
