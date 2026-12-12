"use client";

/**
 * An inline script that runs once, while the server HTML is parsed. On the
 * client it renders as inert text/plain, so React never warns about script
 * tags (Next guide: "Preventing flash before hydration").
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
