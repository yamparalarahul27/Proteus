"use client";

import dynamic from "next/dynamic";

// Agentation: click any element, write a note, and copy feedback that names
// its selector and position, to paste into a coding agent. Development only:
// production builds never load it.
const Agentation = dynamic(() => import("agentation").then((m) => m.Agentation), { ssr: false });

export function DevFeedback() {
  return process.env.NODE_ENV === "development" ? <Agentation appName="Proteus" /> : null;
}
