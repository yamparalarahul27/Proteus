/**
 * The welcome tour: a few full-screen steps a visitor clicks through on
 * their first visit. It frames the Lab around one promise (when to buy,
 * when to sell) and shows where each part lives, so the rest of the app
 * reads as a map of that promise.
 *
 * Plain data and pure functions, so tests can read them without React.
 */
import { scorecard, type Book, type Position, type ScreenToken } from "./mock-data";
import { costBridge, impactCost } from "./plan";
import type { LabRegime } from "./api";
import type { LabStatus } from "./source";

/** localStorage key: set once the visitor finishes or skips the tour. */
export const INTRO_KEY = "lab:intro";

/**
 * Inlined in the root layout's <head>, so it runs while the HTML is parsed.
 * A first-time visitor gets the tour in the first frame, and a returning one
 * never sees it flash. Without storage, the tour opens after hydration.
 */
export const INTRO_SCRIPT = `try{if(!localStorage.getItem(${JSON.stringify(INTRO_KEY)}))document.documentElement.dataset.ltIntro="open"}catch(e){}`;

export type IntroStepId = "welcome" | "buy" | "sell" | "proof" | "begin";

export type IntroStep = {
  id: IntroStepId;
  /** Short name, for the step dots. */
  label: string;
  /** The welcome step has none: the brand is already in the header. */
  eyebrow?: string;
  title: string;
  text: string;
  /** Where this part lives in the app, by its navigation label and route. */
  where?: { label: string; href: string }[];
  /** Marks the step that carries the product's main promise. */
  badge?: string;
};

export const INTRO_STEPS: readonly IntroStep[] = [
  {
    id: "welcome",
    label: "Welcome",
    title: "Know when to buy and sell trending Solana tokens",
    text: "",
  },
  {
    id: "buy",
    label: "When to buy",
    eyebrow: "Step 1 · When to buy",
    title: "It only buys safe tokens",
    text: "Every token must pass six safety checks first.",
    where: [{ label: "Screener", href: "/screener" }],
  },
  {
    id: "sell",
    label: "When to sell",
    eyebrow: "Step 2 · When to sell",
    title: "The exit is set before it buys",
    text: "It sells if the price falls too far, drops back from its high, or time runs out.",
    where: [{ label: "Positions", href: "/positions" }],
    badge: "What it does best",
  },
  {
    id: "proof",
    label: "The proof",
    eyebrow: "Step 3 · The proof",
    title: "Real results, after all costs",
    text: "Every trade pays its fees. Each day’s record is saved on Solana, so it can’t be edited.",
    where: [
      { label: "Strategies", href: "/books" },
      { label: "Proofs", href: "/proofs" },
    ],
  },
  {
    id: "begin",
    label: "Get started",
    eyebrow: "Before you begin",
    title: "Explore first, connect a wallet later",
    text: "",
  },
];

/** The last step's words depend on whether the Lab shows sample or live data. */
export function beginCopy(status: LabStatus) {
  const sample = status === "sample";
  return {
    text: sample
      ? "This is sample data. Nothing happens without your approval."
      : "Strategies trade on paper. Real trades need your wallet’s approval.",
    explore: sample ? "Explore with sample data" : "Explore the Lab",
    wallet: "I have a wallet",
    /** Shown as a strategy's buy waiting on the visitor's approval. */
    approve: "You approve every trade",
    /** The two smaller promises, as chips under it. */
    points: ["No sign-up", "Replay any time from Guide"],
  };
}

/**
 * The background: popular Solana coins, out of focus around the card. Purely
 * decorative, so hovering one names it and claims nothing else. Logos load
 * from CoinGecko's image host (credited on screen); the colour is the
 * coin's ring, and its mark if the logo can't load.
 */
export type BokehSize = "xs" | "sm" | "md" | "lg" | "xl";
export type BackdropCoin = {
  symbol: string;
  name: string;
  /** CoinGecko's large logo. */
  image: string;
  color: string;
  /** Position as a percentage of the screen, and how near it looks. */
  x: number;
  y: number;
  size: BokehSize;
};

const cg = (path: string) => `https://coin-images.coingecko.com/coins/images/${path}`;

export const BACKDROP_COINS: readonly BackdropCoin[] = [
  { symbol: "SOL", name: "Solana", image: cg("4128/large/solana.png"), color: "#9945ff", x: 7, y: 45, size: "xl" },
  { symbol: "JUP", name: "Jupiter", image: cg("34188/large/jup.png"), color: "#1fb79e", x: 95, y: 28, size: "lg" },
  { symbol: "BONK", name: "Bonk", image: cg("28600/large/bonk.jpg"), color: "#f5a300", x: 33, y: 8, size: "lg" },
  { symbol: "WIF", name: "dogwifhat", image: cg("33566/large/dogwifhat.jpg"), color: "#b9875a", x: 74, y: 94, size: "xl" },
  { symbol: "USDC", name: "USDC", image: cg("6319/large/USDC.png"), color: "#2775ca", x: 18, y: 94, size: "lg" },
  { symbol: "JTO", name: "Jito", image: cg("33228/large/jto.png"), color: "#2fb47f", x: 76, y: 4, size: "md" },
  { symbol: "PYTH", name: "Pyth Network", image: cg("31924/large/pyth.png"), color: "#7142cf", x: 6, y: 7, size: "md" },
  { symbol: "RAY", name: "Raydium", image: cg("13928/large/PSigc4ie_400x400.jpg"), color: "#5b6cff", x: 96, y: 64, size: "md" },
  { symbol: "ORCA", name: "Orca", image: cg("17547/large/Orca_Logo.png"), color: "#f2b630", x: 46, y: 93, size: "md" },
  { symbol: "RENDER", name: "Render", image: cg("11636/large/rndr.png"), color: "#e3342f", x: 8, y: 82, size: "md" },
  { symbol: "HNT", name: "Helium", image: cg("4284/large/helium_logo_use.png"), color: "#474dff", x: 91, y: 9, size: "sm" },
  { symbol: "PENGU", name: "Pudgy Penguins", image: cg("52622/large/PUDGY_PENGUINS_PENGU_PFP.png"), color: "#4aa3df", x: 48, y: 3, size: "sm" },
  { symbol: "POPCAT", name: "Popcat", image: cg("33760/large/image.jpg"), color: "#d98a3a", x: 4, y: 26, size: "sm" },
  { symbol: "W", name: "Wormhole", image: cg("35087/large/W_Token_%283%29.png"), color: "#3a3a4a", x: 60, y: 97, size: "sm" },
  { symbol: "KMNO", name: "Kamino", image: cg("35801/large/Kamino_200x200.png"), color: "#4c7bf4", x: 91, y: 84, size: "sm" },
  { symbol: "DRIFT", name: "Drift", image: cg("37509/large/DRIFT.png"), color: "#9468f1", x: 19, y: 4, size: "xs" },
  { symbol: "TNSR", name: "Tensor", image: cg("35972/large/tnsr.png"), color: "#2a2a33", x: 3, y: 66, size: "xs" },
  { symbol: "MEW", name: "cat in a dogs world", image: cg("36440/large/MEW.png"), color: "#e59a5b", x: 62, y: 7, size: "xs" },
  { symbol: "BOME", name: "Book of Meme", image: cg("36071/large/bome.png"), color: "#3a8f5c", x: 92, y: 48, size: "xs" },
  { symbol: "JitoSOL", name: "Jito Staked SOL", image: cg("28046/large/JitoSOL_Token_Logo_Green.png"), color: "#34c38f", x: 27, y: 30, size: "xl" },
  { symbol: "mSOL", name: "Marinade Staked SOL", image: cg("17752/large/mSOL.png"), color: "#2f9e8f", x: 72, y: 66, size: "xl" },
];

/** The logo at a size that stays sharp: CoinGecko's small one (about 2 KB) up to 64px, else the large one. */
export function coinLogo(coin: Pick<BackdropCoin, "image" | "size">): string {
  return coin.size === "lg" || coin.size === "xl" ? coin.image : coin.image.replace("/large/", "/small/");
}

export type IntroFacts = {
  screened: number;
  passed: number;
  /** Whether the strategies may buy right now, or null when unknown. */
  market: "rising" | "falling" | null;
  /** One strategy's exit rules, to show what "set before it buys" means. */
  exits: { book: string; stopPct: number; trail: string; holdDays: number } | null;
  /** Net result before and after costs, across all strategies, rounded to the cent. */
  bridge: { before: number; fees: number; impact: number; net: number } | null;
};

/**
 * A book's trail rule ("12% after +15%") in words a newcomer can read:
 * how far below the high it sells, and the gain that switches it on.
 */
export function trailWords(trail: string): { below: string; from: string | null } | null {
  const m = /^(\d+(?:\.\d+)?)%(?: after \+(\d+(?:\.\d+)?)%)?$/.exec(trail.trim());
  if (!m) return null;
  return { below: `${m[1]}% below the high`, from: m[2] ? `once up ${m[2]}%` : null };
}

/** The numbers the tour quotes, read from the same data the dashboard shows. */
export function introFacts(data: {
  books: readonly Book[];
  positions: readonly Position[];
  tokens: readonly ScreenToken[];
  regime: Pick<LabRegime, "state">;
}): IntroFacts {
  const { books, positions, tokens, regime } = data;
  const withTrail = books.find((b) => b.trail && b.trail !== "None") ?? books[0];
  let bridge: IntroFacts["bridge"] = null;
  if (positions.length && books.length) {
    const s = scorecard(undefined, [...positions], [...books]);
    const b = costBridge(s.net, [s.fees, impactCost(positions)]);
    bridge = { before: b.before, fees: b.costs[0], impact: b.costs[1], net: b.net };
  }
  return {
    screened: tokens.length,
    passed: tokens.filter((t) => t.passed).length,
    market: regime.state === "RISK_ON" ? "rising" : regime.state === "RISK_OFF" ? "falling" : null,
    exits: withTrail
      ? {
          book: withTrail.name,
          stopPct: withTrail.stopPct,
          trail: withTrail.trail,
          holdDays: withTrail.holdDays,
        }
      : null,
    bridge,
  };
}
