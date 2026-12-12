"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  canTrade,
  connectWallet,
  createWalletApi,
  disconnectWallet,
  onAccountsChange,
  signIn as signInWith,
  signMessageWith,
  signTransactionWith,
  walletErrorText,
  watchWallets,
  WalletApiError,
  type Session,
  type StandardAccount,
  type StandardWallet,
  type WalletApi,
} from "@/lib/lab/wallet";
import { createPaperApi, PAPER_WALLET } from "@/lib/lab/paper";
import { createPaperWallet } from "@/lib/lab/paper-wallet";
import { useStored, writeStore } from "./ui";

type Busy = "connecting" | "signing-in" | null;
export type WalletState = {
  /**
   * The backend the connected wallet trades through: the paper backend for the
   * paper wallet, else the Lab backend, which is null in sample mode.
   */
  api: WalletApi | null;
  /** The paper wallet is connected: the same steps, with nothing real sent. */
  paper: boolean;
  wallets: StandardWallet[];
  wallet: StandardWallet | null;
  account: StandardAccount | null;
  session: Session | null;
  busy: Busy;
  error: string | null;
  following: string[] | null;
  connect: (wallet: StandardWallet) => Promise<void>;
  disconnect: () => Promise<void>;
  signIn: () => Promise<boolean>;
  signTransaction: (transaction: Uint8Array) => Promise<Uint8Array>;
  setFollowing: (bookId: string, follow: boolean) => Promise<void>;
  /** Call on a 401: the backend no longer accepts the session. */
  expireSession: () => void;
  clearError: () => void;
};

const WalletContext = createContext<WalletState | null>(null);
export function useWallet() {
  const value = useContext(WalletContext);
  if (!value) throw new Error("useWallet needs <WalletProvider>");
  return value;
}

const REMEMBERED = "lab:wallet";
const sessionKey = (address: string) => `lab:session:${address}`;

export function WalletProvider({
  apiUrl,
  children,
}: {
  apiUrl: string | null;
  children: ReactNode;
}) {
  const backend = useMemo(() => (apiUrl ? createWalletApi(apiUrl) : null), [apiUrl]);
  const paperWallet = useMemo(() => createPaperWallet(), []);
  const paperApi = useMemo(() => createPaperApi(), []);
  const [found, setFound] = useState<StandardWallet[]>([]);
  const [wallet, setWallet] = useState<StandardWallet | null>(null);
  const paper = wallet?.name === PAPER_WALLET;
  const api = paper ? paperApi : backend;
  const [account, setAccount] = useState<StandardAccount | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [followingFor, setFollowingFor] = useState<{
    token: string;
    ids: string[];
  } | null>(null);
  const [remembered, setRemembered] = useStored(REMEMBERED);
  const [storedSession] = useStored(
    account ? sessionKey(account.address) : "lab:session:none",
    "session",
  );
  const session = useMemo<Session | null>(() => {
    if (!storedSession) return null;
    try {
      return JSON.parse(storedSession) as Session;
    } catch {
      return null;
    }
  }, [storedSession]);
  const tried = useRef(false);

  // The paper wallet comes first, so anyone can try the steps without a wallet of their own.
  const wallets = useMemo(() => [paperWallet, ...found.filter(canTrade)], [paperWallet, found]);

  useEffect(() => watchWallets(setFound), []);

  // Reconnect the wallet used last time, without a prompt when it allows that.
  useEffect(() => {
    if (tried.current || account || !remembered) return;
    const match = wallets.find((w) => w.name === remembered);
    if (!match) return;
    tried.current = true;
    connectWallet(match, true).then(
      (next) => {
        if (!next) return;
        setWallet(match);
        setAccount(next);
      },
      () => {},
    );
  }, [wallets, remembered, account]);

  useEffect(() => {
    if (!wallet) return;
    return onAccountsChange(wallet, (accounts) => setAccount(accounts[0] ?? null));
  }, [wallet]);

  // Strategies this wallet follows, once signed in.
  useEffect(() => {
    if (!api || !session) return;
    let live = true;
    api.subscriptions(session.token).then(
      ({ book_ids }) => live && setFollowingFor({ token: session.token, ids: book_ids }),
      (e: unknown) => {
        if (!live) return;
        if (e instanceof WalletApiError && e.status === 401 && account)
          writeStore("session", sessionKey(account.address), null);
      },
    );
    return () => {
      live = false;
    };
  }, [api, session, account]);
  const following =
    session && followingFor?.token === session.token ? followingFor.ids : null;

  const value: WalletState = {
    api,
    paper,
    wallets,
    wallet,
    account,
    session,
    busy,
    error,
    following,
    clearError: () => setError(null),
    async connect(next) {
      setBusy("connecting");
      setError(null);
      try {
        const acct = await connectWallet(next);
        if (!acct) throw new Error("The wallet shared no account.");
        setWallet(next);
        setAccount(acct);
        setRemembered(next.name);
      } catch (e) {
        setError(walletErrorText(e));
      } finally {
        setBusy(null);
      }
    },
    async disconnect() {
      if (account) writeStore("session", sessionKey(account.address), null);
      setRemembered(null);
      const current = wallet;
      setWallet(null);
      setAccount(null);
      setFollowingFor(null);
      if (current) await disconnectWallet(current).catch(() => {});
    },
    async signIn() {
      if (!api || !wallet || !account) return false;
      setBusy("signing-in");
      setError(null);
      try {
        const next = await signInWith(api, account.address, (message) =>
          signMessageWith(wallet, account, message),
        );
        writeStore("session", sessionKey(account.address), JSON.stringify(next));
        return true;
      } catch (e) {
        setError(walletErrorText(e));
        return false;
      } finally {
        setBusy(null);
      }
    },
    signTransaction(transaction) {
      if (!wallet || !account) return Promise.reject(new Error("Connect a wallet first."));
      return signTransactionWith(wallet, account, transaction);
    },
    async setFollowing(bookId, follow) {
      if (!api || !session) return;
      try {
        const { book_ids } = follow
          ? await api.follow(session.token, bookId)
          : await api.unfollow(session.token, bookId);
        setFollowingFor({ token: session.token, ids: book_ids });
      } catch (e) {
        if (e instanceof WalletApiError && e.status === 401) value.expireSession();
        setError(walletErrorText(e));
      }
    },
    expireSession() {
      if (account) writeStore("session", sessionKey(account.address), null);
      setFollowingFor(null);
    },
  };
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}
