import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NO_TOUR_MEDIA, TOUR_DIR, tourMedia, type TourMedia } from "./tour-media";

/**
 * What is in public/tour now. Read on the server: at build time for the
 * built site, on every request while developing, so a file dropped in shows
 * up on the next reload.
 */
export function readTourMedia(): TourMedia {
  const dir = join(process.cwd(), "public", TOUR_DIR);
  try {
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => ({ name: d.name, mtimeMs: statSync(join(dir, d.name)).mtimeMs }));
    return tourMedia(files);
  } catch {
    return NO_TOUR_MEDIA;
  }
}
