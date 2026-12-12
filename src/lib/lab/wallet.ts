/**
 * Wallet trading for Long-Tail Lab (alert mode, backend/docs/03 §2.2).
 *
 * The browser never holds keys. A Wallet Standard wallet (Phantom, Solflare,
 * Backpack…) signs two things: the backend's sign-in message, and the unsigned
 * Jupiter swap the backend prepares for a signal. Every response is checked
 * against the shared contract schemas.
 */
import { z } from "zod";
import {
  apiErrorSchema,
  booksResponseSchema,
  positionSchema,
  positionsResponseSchema,
  preparedSignalSchema,
  signalSchema,
} from "@lab-contract/schemas";
import type {
  BookSummary,
  Position as ApiPosition,
  PreparedSignal,
  Signal,
} from "@lab-contract/api";

export type { BookSummary, ApiPosition, PreparedSignal, Signal };

/* ------------------------------------------------------------------ bytes */

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58 (Bitcoin alphabet), the encoding Solana uses for keys and signatures. */
export function base58(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] * 256;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let zeros = "";
  for (const byte of bytes) {
    if (byte !== 0) break;
    zeros += "1";
  }
  return zeros + digits.reverse().map((d) => B58[d]).join("");
}

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

export const shortAddress = (address: string) =>
  `${address.slice(0, 4)}…${address.slice(-4)}`;

/* -------------------------------------------------------- Wallet Standard */

export const SOLANA_MAINNET = "solana:mainnet";

export type StandardAccount = {
  readonly address: string;
  readonly publicKey: Uint8Array;
  readonly chains: readonly string[];
  readonly features: readonly string[];
};
type ConnectFeature = {
  connect(input?: {
    silent?: boolean;
  }): Promise<{ accounts: readonly StandardAccount[] }>;
};
type DisconnectFeature = { disconnect(): Promise<void> };
type EventsFeature = {
  on(
    event: "change",
    listener: (properties: { accounts?: readonly StandardAccount[] }) => void,
  ): () => void;
};
type SignMessageFeature = {
  signMessage(
    ...inputs: { account: StandardAccount; message: Uint8Array }[]
  ): Promise<readonly { signedMessage: Uint8Array; signature: Uint8Array }[]>;
};
type SignTransactionFeature = {
  signTransaction(
    ...inputs: {
      account: StandardAccount;
      transaction: Uint8Array;
      chain?: string;
    }[]
  ): Promise<readonly { signedTransaction: Uint8Array }[]>;
};
export type StandardWallet = {
  readonly name: string;
  readonly icon: string;
  readonly version: string;
  readonly chains: readonly string[];
  readonly accounts: readonly StandardAccount[];
  readonly features: Readonly<Record<string, unknown>>;
};

const feature = <T>(wallet: StandardWallet, name: string) =>
  wallet.features[name] as T | undefined;

/** A wallet that can sign in and sign swaps on Solana. */
export function canTrade(wallet: StandardWallet) {
  return (
    wallet.chains.some((c) => c.startsWith("solana:")) &&
    !!feature(wallet, "standard:connect") &&
    !!feature(wallet, "solana:signMessage") &&
    !!feature(wallet, "solana:signTransaction")
  );
}

/**
 * Discover Wallet Standard wallets. Wallets that loaded first answer the
 * app-ready event; wallets that load later send a register event.
 */
export function watchWallets(
  onChange: (wallets: StandardWallet[]) => void,
  target: EventTarget = window,
): () => void {
  const found = new Set<StandardWallet>();
  const api = {
    register(...wallets: StandardWallet[]) {
      for (const w of wallets) found.add(w);
      onChange([...found]);
      return () => {
        for (const w of wallets) found.delete(w);
        onChange([...found]);
      };
    },
  };
  const listener = (event: Event) => {
    const callback = (event as CustomEvent).detail;
    if (typeof callback === "function") callback(api);
  };
  target.addEventListener("wallet-standard:register-wallet", listener);
  target.dispatchEvent(
    new CustomEvent("wallet-standard:app-ready", { detail: api }),
  );
  return () =>
    target.removeEventListener("wallet-standard:register-wallet", listener);
}

export async function connectWallet(wallet: StandardWallet, silent = false) {
  const connect = feature<ConnectFeature>(wallet, "standard:connect");
  if (!connect) throw new Error("This wallet cannot connect.");
  const { accounts } = await connect.connect(silent ? { silent } : undefined);
  return accounts[0] ?? wallet.accounts[0] ?? null;
}

export async function disconnectWallet(wallet: StandardWallet) {
  await feature<DisconnectFeature>(wallet, "standard:disconnect")?.disconnect();
}

export function onAccountsChange(
  wallet: StandardWallet,
  listener: (accounts: readonly StandardAccount[]) => void,
) {
  const events = feature<EventsFeature>(wallet, "standard:events");
  return (
    events?.on("change", ({ accounts }) => {
      if (accounts) listener(accounts);
    }) ?? (() => {})
  );
}

export async function signMessageWith(
  wallet: StandardWallet,
  account: StandardAccount,
  message: Uint8Array,
) {
  const signer = feature<SignMessageFeature>(wallet, "solana:signMessage");
  if (!signer) throw new Error("This wallet cannot sign messages.");
  const [output] = await signer.signMessage({ account, message });
  return output.signature;
}

export async function signTransactionWith(
  wallet: StandardWallet,
  account: StandardAccount,
  transaction: Uint8Array,
) {
  const signer = feature<SignTransactionFeature>(
    wallet,
    "solana:signTransaction",
  );
  if (!signer) throw new Error("This wallet cannot sign transactions.");
  const [output] = await signer.signTransaction({
    account,
    transaction,
    chain: SOLANA_MAINNET,
  });
  return output.signedTransaction;
}

/* ------------------------------------------------------------ backend API */

const challengeSchema = z.object({
  nonce: z.string().min(1),
  message: z.string().min(1),
  expires_at: z.string(),
});
const sessionSchema = z.object({ token: z.string().min(1), expires_at: z.string() });
const subscriptionsSchema = z.object({ book_ids: z.array(z.string()) });
const submitSchema = z.object({
  signal: signalSchema,
  position: positionSchema.optional(),
});
export type Session = { token: string; expiresAt: string };
export type SubmitResult = z.infer<typeof submitSchema>;

export class WalletApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WalletApiError";
  }
}

const REQUEST_TIMEOUT_MS = 20_000;

export function createWalletApi(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  const base = baseUrl.replace(/\/+$/, "");
  async function call<T extends z.ZodType>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    schema: T,
    options: { token?: string; body?: unknown } = {},
  ): Promise<z.infer<T>> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await fetchImpl(`${base}/api${path}`, {
        method,
        headers,
        cache: "no-store",
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new WalletApiError(0, "NETWORK", "Could not reach the Lab backend.");
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = apiErrorSchema.safeParse(body);
      throw new WalletApiError(
        response.status,
        error.success ? error.data.error.code : "HTTP_ERROR",
        error.success ? error.data.error.message : `HTTP ${response.status}`,
      );
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new WalletApiError(
        response.status,
        "BAD_SHAPE",
        "The Lab backend answered in an unexpected shape.",
      );
    return parsed.data;
  }
  const id = encodeURIComponent;
  return {
    challenge: (wallet: string) =>
      call("GET", `/auth/nonce?wallet=${id(wallet)}`, challengeSchema),
    verify: (wallet: string, nonce: string, signature: string) =>
      call("POST", "/auth/verify", sessionSchema, {
        body: { wallet, nonce, signature },
      }),
    books: () => call("GET", "/books", booksResponseSchema),
    subscriptions: (token: string) =>
      call("GET", "/subscriptions", subscriptionsSchema, { token }),
    follow: (token: string, bookId: string) =>
      call("POST", "/subscriptions", subscriptionsSchema, {
        token,
        body: { book_id: bookId },
      }),
    unfollow: (token: string, bookId: string) =>
      call("DELETE", `/subscriptions/${id(bookId)}`, subscriptionsSchema, {
        token,
      }),
    signals: (token: string) =>
      call("GET", "/signals", z.array(signalSchema), { token }),
    positions: (token: string) =>
      call("GET", "/me/positions?status=all&limit=200", positionsResponseSchema, {
        token,
      }),
    prepare: (token: string, signalId: string) =>
      call("POST", `/signals/${id(signalId)}/prepare`, preparedSignalSchema, {
        token,
      }),
    submit: (
      token: string,
      signalId: string,
      requestId: string,
      signedTransaction: string,
    ) =>
      call("POST", `/signals/${id(signalId)}/submit`, submitSchema, {
        token,
        body: { request_id: requestId, signed_transaction: signedTransaction },
      }),
    skip: (token: string, signalId: string) =>
      call("POST", `/signals/${id(signalId)}/skip`, signalSchema, { token }),
    /**
     * B21 (03-Contracts §2.2): move an open alert position's stop and the
     * price where its trail starts. Called only when NEXT_PUBLIC_LAB_USER_STOPS
     * is "on", so a backend without the route is never asked.
     */
    setExits: (
      token: string,
      positionId: string,
      body: { stop_move_pct: string; trail_trigger_pct: string | null },
    ) =>
      call("POST", `/me/positions/${id(positionId)}/exits`, positionSchema, {
        token,
        body,
      }),
  };
}
export type WalletApi = ReturnType<typeof createWalletApi>;

/**
 * Sign in: the wallet signs the backend's challenge, never other text. The
 * message must be the documented sign-in message for this wallet and nonce.
 */
export async function signIn(
  api: WalletApi,
  wallet: string,
  sign: (message: Uint8Array) => Promise<Uint8Array>,
): Promise<Session> {
  const challenge = await api.challenge(wallet);
  const lines = challenge.message.split("\n");
  if (
    lines[0] !== "Long-Tail Lab sign-in" ||
    lines[1] !== `Wallet: ${wallet}` ||
    lines[2] !== `Nonce: ${challenge.nonce}` ||
    !lines[3]?.startsWith("Issued: ") ||
    lines.length !== 4
  )
    throw new WalletApiError(0, "BAD_CHALLENGE", "The sign-in message was not the one expected, so it was not signed.");
  const signature = await sign(new TextEncoder().encode(challenge.message));
  const session = await api.verify(wallet, challenge.nonce, base58(signature));
  return { token: session.token, expiresAt: session.expires_at };
}

/** Sign the prepared swap in the wallet and hand it to the backend to send. */
export async function signAndSubmit(
  api: WalletApi,
  token: string,
  prepared: PreparedSignal,
  sign: (transaction: Uint8Array) => Promise<Uint8Array>,
): Promise<SubmitResult> {
  const signed = await sign(fromBase64(prepared.transaction));
  return api.submit(
    token,
    prepared.signal_id,
    prepared.request_id,
    toBase64(signed),
  );
}

/** Plain-language text for wallet and backend errors. */
export function walletErrorText(error: unknown): string {
  if (error instanceof WalletApiError) {
    switch (error.code) {
      case "AUTH_FAILED":
        return "Sign-in expired or failed. Sign in again.";
      case "SIGNAL_NOT_PENDING":
        return "This signal is no longer open. It may have expired or already been handled.";
      case "RISK_REJECT":
        return `Risk checks blocked this trade (${error.message}).`;
      case "EXECUTE_FAILED":
        return "The swap failed on Solana. No position was opened.";
      case "FORBIDDEN":
        return "This signal belongs to a different wallet.";
      default:
        if (error.status === 403) return "This signal belongs to a different wallet.";
        if (error.status === 409) return "This signal changed. Refresh and try again.";
        return error.message;
    }
  }
  const text = error instanceof Error ? error.message : String(error);
  if (/reject|denied|declined|cancel/i.test(text) || (error as { code?: number })?.code === 4001)
    return "You declined the request in your wallet.";
  return text || "Something went wrong.";
}

export type LiveMode = BookSummary["live_mode"];
export type { ApiPosition as WalletPosition };
