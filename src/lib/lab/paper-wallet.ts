/**
 * The paper wallet: a Wallet Standard wallet like Phantom or Solflare, so the
 * Lab connects, signs in and signs swaps with it through the same code. It
 * holds no keys and signs nothing real. Where a real wallet opens its popup,
 * it asks through a prompt on the page (PaperWalletPrompt), showing what it
 * is approving, and its "signature" is a stand-in the paper backend accepts.
 */
import { PAPER_WALLET, paperStore, readPaperSwap } from "./paper";
import type { StandardAccount, StandardWallet } from "./wallet";

export const PAPER_CHAIN = "solana:paper";

/** A paper sheet with a folded corner, in the brand violet. */
export const PAPER_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5b2bd6"/><path d="M10 7h8.5L23 11.5V24a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" fill="#fff"/><path d="M18.5 7v4.5H23" fill="none" stroke="#bba6fa" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 15.5h8M12 18.5h8M12 21.5h5" stroke="#bba6fa" stroke-width="1.5" stroke-linecap="round"/></svg>',
)}`;

/** What the paper wallet is asking you to approve. */
export type PaperRequest =
  | { kind: "connect"; address: string }
  | { kind: "message"; text: string }
  | { kind: "swap"; send: string; receive: string };

type Pending = { request: PaperRequest; resolve: () => void; reject: (error: Error) => void };
type Requests = { pending: Pending | null; listeners: Set<() => void> };

/**
 * The open request is kept on the page, not in this module: when the dev
 * server reloads this code, the new copy finds the request still open and its
 * prompt shows it, instead of the sign-in waiting on a prompt that's gone.
 */
const requests: Requests = ((globalThis as Record<symbol, Requests | undefined>)[Symbol.for("proteus.paperRequest")] ??= {
  pending: null,
  listeners: new Set(),
});
const emit = () => requests.listeners.forEach((l) => l());

export function subscribePaperRequest(listener: () => void) {
  requests.listeners.add(listener);
  return () => {
    requests.listeners.delete(listener);
  };
}
export const currentPaperRequest = () => requests.pending?.request ?? null;

/** Approve or decline the open request, as you would in a wallet's popup. */
export function answerPaperRequest(approve: boolean) {
  const open = requests.pending;
  if (!open) return;
  requests.pending = null;
  emit();
  if (approve) open.resolve();
  else open.reject(new Error("User rejected the request."));
}

function ask(request: PaperRequest) {
  // A new request replaces one left open, as a wallet closes its old popup.
  if (requests.pending) answerPaperRequest(false);
  return new Promise<void>((resolve, reject) => {
    requests.pending = { request, resolve, reject };
    emit();
  });
}

export function createPaperWallet(): StandardWallet {
  const account = (): StandardAccount => ({
    address: paperStore.read().address,
    publicKey: new Uint8Array(32),
    chains: [PAPER_CHAIN],
    features: ["solana:signMessage", "solana:signTransaction"],
  });
  return {
    name: PAPER_WALLET,
    icon: PAPER_ICON,
    version: "1.0.0",
    chains: [PAPER_CHAIN],
    get accounts() {
      return [account()];
    },
    features: {
      "standard:connect": {
        version: "1.0.0",
        // A silent reconnect (a wallet you used before) asks nothing, as real wallets do.
        async connect(input?: { silent?: boolean }) {
          const state = paperStore.read();
          if (!input?.silent) await ask({ kind: "connect", address: state.address });
          // The address is kept from the first connect on.
          paperStore.write(state);
          return { accounts: [account()] };
        },
      },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => {} },
      "solana:signMessage": {
        version: "1.0.0",
        async signMessage(...inputs: { account: StandardAccount; message: Uint8Array }[]) {
          const [{ message }] = inputs;
          await ask({ kind: "message", text: new TextDecoder().decode(message) });
          return [{ signedMessage: message, signature: new Uint8Array(64).fill(80) }];
        },
      },
      "solana:signTransaction": {
        version: "1.0.0",
        async signTransaction(...inputs: { account: StandardAccount; transaction: Uint8Array }[]) {
          const [{ transaction }] = inputs;
          const swap = readPaperSwap(transaction);
          if (!swap) throw new Error("The paper wallet signs paper swaps only.");
          await ask({ kind: "swap", send: swap.send, receive: swap.receive });
          return [{ signedTransaction: transaction }];
        },
      },
    },
  };
}
