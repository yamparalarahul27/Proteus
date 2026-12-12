/**
 * The quick tour: the app's features one at a time, in the order a new
 * person needs them, starting where the paper setup ends. Pages not reached
 * yet stay blurred, each offering its step of the tour or a skip, so nothing
 * arrives all at once and nothing is out of reach.
 *
 * Pure state and rules; the screens are in components/lab/Journey.tsx.
 */

import { SAMPLE_STOP_BOOK } from "./stops";

export const JOURNEY_KEY = "lab:journey:v1";

/** The pages that stay blurred until their step is reached or skipped. */
export type JourneyPage = "screener" | "strategies" | "positions" | "proofs";

export type JourneyStepId = "screen" | "market" | "compare" | "stops" | "exits" | "proofs" | "alerts" | "wallet";

export type JourneyStep = {
  id: JourneyStepId;
  /** The page this step opens, if it is one that stays blurred until then. */
  page: JourneyPage | null;
  /** Where the step happens. ":book" is the first strategy; null stays on the page you're on. */
  href: string | null;
  /** The element the step rings, marked data-tour="…". */
  target: string;
  /** The question the step answers, as the person would ask it. */
  question: string;
  /** What to do, in one sentence. Clicking the ringed part counts. */
  hint: string;
  /** For a blurred page: what is on it, in one sentence. */
  about?: string;
};

export const JOURNEY: readonly JourneyStep[] = [
  {
    id: "screen",
    page: "screener",
    href: "/screener",
    target: "screener",
    question: "Why did it buy {token}?",
    hint: "Every trending token runs six safety checks first. Open one to see what passed and what didn’t.",
    about: "Every trending token runs six safety checks before a strategy may buy it. See what passed, and what blocks the rest.",
  },
  {
    id: "market",
    page: null,
    href: "/",
    target: "market",
    question: "When does anything buy at all?",
    hint: "Strategies buy only while this light is on: SOL above its 3-day average and most tokens up. Tap the i to see why.",
  },
  {
    id: "compare",
    page: "strategies",
    href: "/books",
    target: "compare",
    question: "Which strategy should I follow?",
    hint: "The same tokens, money and costs for all three. Compare their results after fees here.",
    about: "Three rule sets on the same tokens, money and costs, side by side, with every trade they made.",
  },
  {
    id: "stops",
    page: null,
    href: "/books/:book",
    target: "stops",
    question: "Does a stop sell where it should?",
    hint: "Every stop this strategy hit, graded against the loss it planned at entry. Open one to see how far its sale slipped.",
  },
  {
    id: "exits",
    page: "positions",
    href: "/positions",
    target: "positions",
    question: "How do trades end?",
    hint: "Open a position to see its stop, trailing stop and time limit. History shows which one sold each trade.",
    about: "Every position with the stop, trailing stop and time limit it opened with, and which one sold it.",
  },
  {
    id: "proofs",
    page: "proofs",
    href: "/proofs",
    target: "proofs",
    question: "Can I trust these numbers?",
    hint: "Each day’s journal is sealed on Solana. Open a day to check it yourself, in your browser.",
    about: "Each day’s trading journal is sealed on Solana, so anyone can check that no result was changed later.",
  },
  {
    id: "alerts",
    page: null,
    href: "/",
    target: "follow",
    question: "How do I stay in the loop?",
    hint: "Watch a strategy on this device, or get its trades on Telegram.",
  },
  {
    id: "wallet",
    page: null,
    href: null,
    target: "wallet",
    question: "Ready for the real thing?",
    hint: "Connect your own wallet here. The same steps you just took on paper, as real swaps you sign.",
  },
];

export type JourneyState = {
  v: 1;
  /** On from the paper setup, or from the Guide. Until then nothing is blurred. */
  started: boolean;
  /** Ended or finished: everything is open and the tour card is gone. */
  ended: boolean;
  done: JourneyStepId[];
  /** Pages opened by a skip, or by starting their step. */
  open: JourneyPage[];
  /** The step being shown now, its part ringed. */
  active: JourneyStepId | null;
  /** "Not now": the tour card shrinks to a small pill. */
  tucked: boolean;
};

export const freshJourney = (): JourneyState => ({
  v: 1,
  started: false,
  ended: false,
  done: [],
  open: [],
  active: null,
  tucked: false,
});

const IDS = new Set<string>(JOURNEY.map((s) => s.id));
const PAGES = new Set<string>(["screener", "strategies", "positions", "proofs"]);

export function parseJourney(raw: string | null): JourneyState {
  if (!raw) return freshJourney();
  try {
    const s = JSON.parse(raw) as Partial<JourneyState>;
    if (s?.v !== 1) return freshJourney();
    return {
      v: 1,
      started: s.started === true,
      ended: s.ended === true,
      done: (s.done ?? []).filter((id): id is JourneyStepId => IDS.has(id)),
      open: (s.open ?? []).filter((p): p is JourneyPage => PAGES.has(p)),
      active: s.active && IDS.has(s.active) ? s.active : null,
      tucked: s.tucked === true,
    };
  } catch {
    return freshJourney();
  }
}

export const stepById = (id: JourneyStepId) => JOURNEY.find((s) => s.id === id)!;
export const stepNumber = (id: JourneyStepId) => JOURNEY.findIndex((s) => s.id === id) + 1;
const stepForPage = (page: JourneyPage) => JOURNEY.find((s) => s.page === page)!;

/** The page a path belongs to, when it is one the tour keeps blurred. A strategy's own page goes with Strategies. */
export function pageOf(pathname: string): JourneyPage | null {
  if (pathname.startsWith("/screener")) return "screener";
  if (pathname.startsWith("/books")) return "strategies";
  if (pathname.startsWith("/positions")) return "positions";
  if (pathname.startsWith("/proofs")) return "proofs";
  return null;
}

/** Blurred: the tour is on, and this page's step is neither done, started nor skipped. */
export const locked = (s: JourneyState, page: JourneyPage) =>
  s.started && !s.ended && !s.open.includes(page) && !s.done.includes(stepForPage(page).id);

/** The step to offer next: the one being shown, else the first not done. */
export function currentStep(s: JourneyState): JourneyStep | null {
  if (s.active && !s.done.includes(s.active)) return stepById(s.active);
  return JOURNEY.find((step) => !s.done.includes(step.id)) ?? null;
}

export const allDone = (s: JourneyState) => JOURNEY.every((step) => s.done.includes(step.id));

/** Start (or pick up) the tour. A tour that was ended starts over. */
export function startJourney(s: JourneyState): JourneyState {
  if (s.started && !s.ended) return s;
  return { ...freshJourney(), started: true };
}

/** Show a step: its page opens and its part is ringed. */
export function showStep(s: JourneyState, id: JourneyStepId): JourneyState {
  const page = stepById(id).page;
  return {
    ...startJourney(s),
    active: id,
    tucked: false,
    open: page && !s.open.includes(page) ? [...s.open, page] : s.open,
  };
}

export function completeStep(s: JourneyState, id: JourneyStepId): JourneyState {
  if (s.done.includes(id)) return s.active === id ? { ...s, active: null } : s;
  return { ...s, done: [...s.done, id], active: s.active === id ? null : s.active };
}

/** "Skip, show me": the page opens without its step. */
export const skipPage = (s: JourneyState, page: JourneyPage): JourneyState =>
  s.open.includes(page) ? s : { ...s, open: [...s.open, page] };

export const tuckJourney = (s: JourneyState, tucked: boolean): JourneyState => ({ ...s, tucked });

/** End the tour: everything opens and the card goes. The Guide can start it again. */
export const endJourney = (s: JourneyState): JourneyState => ({ ...s, ended: true, active: null });

/**
 * Where a step happens. ":book" is the strategy whose stop outcomes show:
 * on sample data only the sample walkthrough's strategy has them, live data
 * grades every strategy, so the first one does.
 */
export function stepHref(step: JourneyStep, { sample, firstBook }: { sample: boolean; firstBook: string | undefined }) {
  if (step.href === null) return null;
  const book = sample ? SAMPLE_STOP_BOOK : (firstBook ?? "");
  return step.href.replace(":book", book).replace(/\/$/, "") || "/";
}

/** The question, with the token from the paper trade when there is one. */
export const stepQuestion = (step: JourneyStep, token: string | null) =>
  step.question.includes("{token}")
    ? token
      ? step.question.replace("{token}", token)
      : "Why does a strategy buy a token?"
    : step.question;
