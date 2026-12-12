"use client";

import Link, { useLinkStatus } from "next/link";
import Image from "next/image";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { labConfig, statusLine, useLabData } from "@/lib/lab/source";
import { LabDataContext, ShellContext, type FollowIntent } from "./context";
import { INTRO_KEY } from "@/lib/lab/intro";
import { AlertsPanel } from "./Alerts";
import { GuidePanel } from "./Guide";
import { Intro, type IntroChoice } from "./Intro";
import { EmptyState, type Icon, IconSwap, useHydrated, useStored, writeStore } from "./ui";
import { TriangleMark } from "./TriangleLoader";
import { WalletButton, WalletPanel } from "./Wallet";
import { WalletProvider } from "./wallet-context";
import {
  ArrowUpRightIcon,
  BroadcastIcon,
  CircleNotchIcon,
  CoinsIcon,
  CompassIcon,
  FlaskIcon,
  HouseIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  StrategyIcon,
  SwapIcon,
  WifiSlashIcon,
  XIcon,
} from "./icons";
import "./lab.css";

const NAV = [
  { href: "/", label: "Overview", icon: HouseIcon },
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

/** A dock icon that traces the triangle while its page is on the way. */
function DockIcon({ icon: NavIcon, active }: { icon: Icon; active: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <IconSwap
      show={pending ? "wait" : active ? "on" : "off"}
      icons={{
        off: <NavIcon size={20} />,
        on: <NavIcon size={20} weight="fill" />,
        wait: <TriangleMark size={20} line={1.6} className="lt-dock-tri" />,
      }}
    />
  );
}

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

  // Once the page scrolls, the top bar shrinks to the logo, the guide icon
  // and the wallet button. A data attribute, so scrolling re-renders nothing.
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const update = () => el.toggleAttribute("data-compact", window.scrollY > 16);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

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
          <div className={`lt${noticeShown ? " has-notice" : ""}`} inert={introOpen}>
            <a className="lt-skip" href="#lt-main">
              Skip to content
            </a>

            <div className="lt-body">
              {/* The purple band behind the bar and the page title. Its height follows the title (see Page). */}
              <div className="lt-band" aria-hidden />
              <header className="lt-top" ref={top}>
                <Link className="lt-brand lt-top-brand" href="/" aria-label="Proteus overview">
                  <Image src="/brand/tokenedge.svg" width={24} height={24} alt="" />
                  <span>Proteus</span>
                </Link>
                <span className="lt-top-space" />
                <button
                  type="button"
                  className="lt-button ghost lt-guide-button"
                  aria-label="Guide"
                  title="Guide"
                  onClick={() => actions.openGuide()}
                >
                  <CompassIcon size={18} />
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
                  Data by CoinGecko API <ArrowUpRightIcon size={13} />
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
                      <DockIcon icon={NavIcon} active={active} />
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
              {/* Where the data comes from: a dot, named on hover; it opens the guide. */}
              <button
                type="button"
                className={`lt-dock-item lt-dock-status ${data.status}`}
                aria-label={`${status.label}${status.detail ? `, ${status.detail}` : ""}. Open the guide`}
                onClick={() => actions.openGuide()}
              >
                <span className="lt-dock-tile">
                  <IconSwap
                    show={data.status === "loading" ? "wait" : "dot"}
                    icons={{ wait: <CircleNotchIcon size={14} className="lt-spin" />, dot: <i className="lt-status-dot" /> }}
                  />
                </span>
                <span className="lt-dock-label">{status.label}</span>
              </button>
            </nav>

            {/* Where the data comes from, in words: a strip along the bottom edge,
                under the dock, until it's dismissed. Phones get the short line. */}
            {noticeShown && (
              <div className={`lt-banner lt-notice ${banner === "sample" ? "warning" : "brand"}`}>
                {banner === "sample" ? (
                  <FlaskIcon size={16} aria-hidden />
                ) : (
                  <BroadcastIcon size={16} aria-hidden />
                )}
                <p>
                  {banner === "sample" ? (
                    <>
                      <strong>Sample data.</strong>{" "}
                      <span className="lt-notice-full">
                        Fictional tokens and simulated fills, so you can explore before the
                        backend is connected.
                      </span>
                      <span className="lt-notice-short">Fictional fills.</span>
                    </>
                  ) : (
                    <>
                      <strong>Live market data, paper fills.</strong>{" "}
                      <span className="lt-notice-full">
                        Strategies trade on paper. Real swaps happen only when you approve
                        them in your wallet.
                      </span>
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
