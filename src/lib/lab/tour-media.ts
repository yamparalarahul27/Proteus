import { JOURNEY, type JourneyStepId } from "./journey";

/**
 * The guide's photo and voice notes for the quick tour, found by name in
 * public/tour: a photo whose name starts with "face" (the newest one wins, so
 * a new photo never shows an old cached copy), and one voice note per step
 * named by its id, such as screen.m4a. Steps without a note simply stay quiet.
 */
export type TourMedia = {
  face: string | null;
  voice: Partial<Record<JourneyStepId, string>>;
};

export const TOUR_DIR = "tour";
export const NO_TOUR_MEDIA: TourMedia = { face: null, voice: {} };

const PHOTO = /^face[\w-]*\.(jpe?g|png|webp|avif)$/i;
const VOICE = /^([a-z]+)\.(mp3|m4a|aac|wav|ogg|oga|opus|webm)$/i;
const STEP_IDS = new Set<string>(JOURNEY.map((s) => s.id));

export type TourFile = { name: string; mtimeMs: number };

export function tourMedia(files: readonly TourFile[]): TourMedia {
  const newest = [...files].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const photo = newest.find((f) => PHOTO.test(f.name));
  const voice: TourMedia["voice"] = {};
  for (const f of newest) {
    const id = VOICE.exec(f.name)?.[1].toLowerCase();
    if (!id || !STEP_IDS.has(id) || voice[id as JourneyStepId]) continue;
    // The file's time in the address, so a new recording is never played from cache.
    voice[id as JourneyStepId] = `/${TOUR_DIR}/${encodeURIComponent(f.name)}?v=${Math.round(f.mtimeMs).toString(36)}`;
  }
  return { face: photo ? `/${TOUR_DIR}/${encodeURIComponent(photo.name)}` : null, voice };
}
