"use client";

import Link from "next/link";
import Image from "next/image";
import { Suspense, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { GaugeIcon } from "@phosphor-icons/react/dist/csr/Gauge";
import { StrategyIcon } from "@phosphor-icons/react/dist/csr/Strategy";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { SealCheckIcon } from "@phosphor-icons/react/dist/csr/SealCheck";
import { SwapIcon } from "@phosphor-icons/react/dist/csr/Swap";
import { CompassIcon } from "@phosphor-icons/react/dist/csr/Compass";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { FlaskIcon } from "@phosphor-icons/react/dist/csr/Flask";
import { BroadcastIcon } from "@phosphor-icons/react/dist/csr/Broadcast";
import { WifiSlashIcon } from "@phosphor-icons/react/dist/csr/WifiSlash";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { labConfig, statusLine, useLabData } from "@/lib/lab/source";
import { LabDataContext, ShellContext, type FollowIntent } from "./context";
import { INTRO_KEY } from "@/lib/lab/intro";
import { AlertsPanel } from "./Alerts";
import { GuidePanel } from "./Guide";
import { Intro, type IntroChoice } from "./Intro";
import { EmptyState, useHydrated, useStored, writeStore } from "./ui";
import { WalletButton, WalletPanel } from "./Wallet";
import { WalletProvider } from "./wallet-context";
import "./lab.css";

const NAV = [
  { href: "/", label: "Overview", icon: GaugeIcon },
  { href: "/books", label: "Strategies", icon: StrategyIcon },
  { href: "/positions", label: "Positions", icon: CoinsIcon },
  { href: "/screener", label: "Screener", icon: ShieldCheckIcon },
  { href: "/proofs", label: "Proofs", icon: SealCheckIcon },
  { href: "/trade", label: "Trade", icon: SwapIcon },
];
const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);
const utcClock = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }).format(new Date(at));

export function LabShell({ children }: { children: ReactNode }) {
  const data = useLabData();
  const { apiUrl } = labConfig();
  const pathname = usePathname();
  const status = statusLine(data);

  const [guide, setGuide] = useState({ open: false, step: 0 });
  const [wallet, setWallet] = useState<{ open: boolean; intent: FollowIntent | null }>({ open: false, intent: null });
  const [alerts, setAlerts] = useState<{ open: boolean; bookId: string | null }>({ open: false, bookId: null });
  const banner = data.status === "sample" ? "sample" : "live";
  const [bannerClosed, setBannerClosed] = useStored(`lab:banner:${banner}`);
  const [errorClosedFor, setErrorClosedFor] = useState<string | null>(null);
  const errorKey = data.asOf ?? "none";
  const errorShown = data.status === "error" && errorClosedFor !== errorKey;
  const noticeShown = data.status !== "error" && data.status !== "loading" && bannerClosed === null;
  // The banner already says where the data comes from; the tag in the top
  // bar takes over only once it is closed (and while loading, which has none).
  const bannerShown = errorShown || noticeShown;

  // The welcome tour opens once per device, before anything else. Until
  // hydration it is server-rendered and shown by INTRO_SCRIPT alone.
  const hydrated = useHydrated();
  const [introSeen, setIntroSeen] = useStored(INTRO_KEY);
  const [replay, setReplay] = useState(0);
  const introOpen = replay > 0 || (hydrated && introSeen === null);
  const focusAfterIntro = useRef(false);
  // A layout effect, so the attribute is back before paint after React's
  // development remount clears it from <html>.
  useLayoutEffect(() => {
    if (!hydrated) return;
    const html = document.documentElement;
    if (introOpen) html.dataset.ltIntro = "open";
    else delete html.dataset.ltIntro;
    // The page stops being inert only in this render, so focus moves now.
    if (!introOpen && focusAfterIntro.current) {
      focusAfterIntro.current = false;
      document.getElementById("lt-main")?.focus({ preventScroll: true });
    }
    return () => {
      delete html.dataset.ltIntro;
    };
  }, [hydrated, introOpen]);

  const actions = {
    openGuide: (step = 0) => setGuide({ open: true, step }),
    openIntro: () => {
      setGuide((g) => ({ ...g, open: false }));
      setReplay((n) => n + 1);
    },
    openWallet: (intent?: FollowIntent) => setWallet({ open: true, intent: intent ?? null }),
    openAlerts: (bookId: string) => setAlerts({ open: true, bookId }),
  };
  const finishIntro = (choice: IntroChoice) => {
    setIntroSeen("done");
    setReplay(0);
    // The tour replaces the overview's "New here?" tip.
    writeStore("local", "lab:guide-card", "closed");
    if (choice === "wallet") actions.openWallet();
    else focusAfterIntro.current = true;
  };

  return (
    <LabDataContext.Provider value={data}>
      <WalletProvider apiUrl={apiUrl}>
        <ShellContext.Provider value={actions}>
          <div className="lt" inert={introOpen}>
            <a className="lt-skip" href="#lt-main">
              Skip to content
            </a>

            <div className="lt-body">
              <header className="lt-top">
                <Link className="lt-brand lt-top-brand" href="/" aria-label="Long-Tail Lab overview">
                  <Image src="/brand/tokenedge.svg" width={24} height={24} alt="" />
                  <span>Long-Tail Lab</span>
                </Link>
                {!bannerShown && (
                  <span className={`lt-status ${status.tone}`} title={status.detail}>
                    {data.status === "loading" ? (
                      <CircleNotchIcon size={15} className="lt-spin" aria-hidden />
                    ) : data.status === "error" ? (
                      <WifiSlashIcon size={15} aria-hidden />
                    ) : data.status === "live" ? (
                      <i className="lt-live-dot" aria-hidden />
                    ) : (
                      <FlaskIcon size={15} aria-hidden />
                    )}
                    <span>{status.label}</span>
                  </span>
                )}
                <span className="lt-top-space" />
                <button
                  type="button"
                  className="lt-button ghost lt-guide-button"
                  aria-label="Guide"
                  title="Guide"
                  onClick={() => actions.openGuide()}
                >
                  <CompassIcon size={18} aria-hidden />
                  <span>Guide</span>
                </button>
                <WalletButton onOpen={() => actions.openWallet()} />
              </header>

              {errorShown && (
                <div className="lt-banner negative" role="alert">
                  <WifiSlashIcon size={18} aria-hidden />
                  <p>
                    <strong>Can’t reach the Lab backend.</strong>{" "}
                    {data.asOf
                      ? `Showing data from ${utcClock(data.asOf)} UTC. Retrying every 30 seconds.`
                      : "Retrying every 30 seconds."}
                  </p>
                  <button
                    type="button"
                    className="lt-icon-button"
                    onClick={() => setErrorClosedFor(errorKey)}
                    aria-label="Dismiss"
                  >
                    <XIcon size={16} aria-hidden />
                  </button>
                </div>
              )}
              {noticeShown && (
                <div className={`lt-banner ${banner === "sample" ? "warning" : "brand"}`}>
                  {banner === "sample" ? (
                    <FlaskIcon size={18} aria-hidden />
                  ) : (
                    <BroadcastIcon size={18} aria-hidden />
                  )}
                  <p>
                    {banner === "sample" ? (
                      <>
                        <strong>Sample data.</strong> Fictional tokens and simulated
                        fills, so you can explore before the backend is connected.
                      </>
                    ) : (
                      <>
                        <strong>Live market data, paper fills.</strong> Strategies trade
                        on paper. Real swaps happen only when you approve them in your
                        wallet.
                      </>
                    )}
                  </p>
                  <button
                    type="button"
                    className="lt-text-button"
                    onClick={() => actions.openGuide()}
                  >
                    How it works
                  </button>
                  <button
                    type="button"
                    className="lt-icon-button"
                    onClick={() => setBannerClosed("closed")}
                    aria-label="Dismiss"
                  >
                    <XIcon size={16} aria-hidden />
                  </button>
                </div>
              )}

              <main id="lt-main" className="lt-main" tabIndex={-1}>
                {data.status === "loading" ? (
                  <Skeleton />
                ) : data.status === "error" && !data.asOf ? (
                  <EmptyState
                    icon={WifiSlashIcon}
                    tone="negative"
                    title="The Lab backend isn’t answering"
                  >
                    Nothing has loaded yet. The page tries again every 30 seconds, so
                    you can leave it open.
                  </EmptyState>
                ) : (
                  <Suspense fallback={<Skeleton />}>{children}</Suspense>
                )}
              </main>
              <footer className="lt-foot">
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  Data by CoinGecko API <ArrowUpRightIcon size={13} aria-hidden />
                </a>
                <span>Swaps quoted by Jupiter</span>
                <span>Paper results are simulated, not a performance claim</span>
                <span>Times in UTC</span>
                <Link href="/operations">Proteus workspace</Link>
              </footer>
            </div>

            {/* The site's navigation: a dock that stays at the bottom of every page. */}
            <nav className="lt-dock" aria-label="Main">
              {NAV.map(({ href, label, icon: NavIcon }) => {
                const active = isActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className="lt-dock-item"
                    aria-label={label}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="lt-dock-tile">
                      <NavIcon size={20} weight={active ? "fill" : "regular"} aria-hidden />
                      {/* The current page shows its name; the link is named by aria-label. */}
                      {active && (
                        <span className="lt-dock-name" aria-hidden>
                          {label}
                        </span>
                      )}
                    </span>
                    <span className="lt-dock-label">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
          <GuidePanel
            open={guide.open}
            step={guide.step}
            setStep={(step) => setGuide({ open: true, step })}
            onClose={() => setGuide((g) => ({ ...g, open: false }))}
            onReplayIntro={actions.openIntro}
          />
          <WalletPanel open={wallet.open} intent={wallet.intent} onClose={() => setWallet((w) => ({ ...w, open: false }))} />
          <AlertsPanel open={alerts.open} bookId={alerts.bookId} onClose={() => setAlerts((a) => ({ ...a, open: false }))} />
          {(!hydrated || introOpen) && <Intro key={replay} open={introOpen} onDone={finishIntro} />}
        </ShellContext.Provider>
      </WalletProvider>
    </LabDataContext.Provider>
  );
}

function Skeleton() {
  return (
    <div className="lt-skeleton" role="status" aria-label="Loading">
      <span className="h" />
      <div>
        <span />
        <span />
        <span />
      </div>
      <span className="block" />
    </div>
  );
}
