import type { LabData } from "./source";

/**
 * The bot trades from two wallets: on paper, every strategy with fills priced
 * from live Jupiter quotes, and live, real swaps from its own wallet. The
 * whole app shows one of them at a time.
 */
export type WalletView = "paper" | "live";

/** The bot's live wallet: a public address, linked to Solscan. */
export const LIVE_WALLET = "5LSKBasm5h9p6GiHpQJDM9CPBEbYkwDSVcGkqFSBoFCs";

/** The open-source repository: clone it to run your own bot. */
export const GITHUB_URL = "https://github.com/yamparalarahul27/Proteus";

export const solscanTx = (signature: string) => `https://solscan.io/tx/${encodeURIComponent(signature)}`;
export const solscanAccount = (address: string) => `https://solscan.io/account/${encodeURIComponent(address)}`;

/** A file (blob) or folder (tree) in the repository, on main. */
export const repoFile = (path: string, kind: "blob" | "tree" = "blob") => `${GITHUB_URL}/${kind}/main/${path}`;

/**
 * The data as the chosen wallet sees it. Live swaps in the live trades, and
 * each strategy's pot becomes the capital it has traded live: the API has no
 * live pot, so results read against what actually went in.
 */
export function forView(data: LabData, view: WalletView): LabData {
  if (view === "paper") return { ...data, view };
  const traded = (bookId: string) =>
    data.livePositions.filter((p) => p.bookId === bookId).reduce((n, p) => n + p.cost, 0);
  return {
    ...data,
    view,
    positions: data.livePositions,
    books: data.books.map((b) => ({ ...b, pot: traded(b.id) })),
  };
}
