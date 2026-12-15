"use client";

import { CoinGeckoMark } from "@/components/CoinGeckoMark";
import Link, { useLinkStatus } from "next/link";
import Image from "next/image";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { labConfig, sourceAge, statusLine, useLabData } from "@/lib/lab/source";
import type { SourceTime } from "@/lib/lab/api";
import { LabDataContext, ShellContext, type FollowIntent } from "./context";
import { INTRO_KEY } from "@/lib/lab/intro";
import { readPaper, resetPaper, setPaperSetup } from "@/lib/lab/paper";
import { shortAddress } from "@/lib/lab/wallet";
import { GITHUB_URL, LIVE_WALLET, forView, solscanAccount, type WalletView } from "@/lib/lab/wallets";
import { currentStep, showStep, startJourney, stepHref } from "@/lib/lab/journey";
import { AlertsPanel } from "./Alerts";
import { GuidePanel } from "./Guide";
import { Intro } from "./Intro";
import { PaperWalletPrompt } from "./Paper";
import { TourCard, TourGate, TourMediaProvider, readJourney, speak, updateJourney, useJourney } from "./Journey";
import type { TourMedia } from "@/lib/lab/tour-media";
import { EmptyState, type Icon, IconSwap, SolanaMark, useHydrated, useNow, useStored, writeStore } from "./ui";
import { TriangleMark } from "./TriangleLoader";
import { WalletPanel } from "./Wallet";
import { GithubLink, WalletSwitch } from "./Wallets";
import { WalletProvider } from "./wallet-context";
import {
  ArrowUpRightIcon,
  CircleNotchIcon,
  CodeIcon,
  ClockIcon,
  CoinsIcon,
  CompassIcon,
  GithubMark,
  HouseIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  StrategyIcon,
  SwapIcon,
  WifiSlashIcon,
  XIcon,
} from "./icons";
import "./lab.css";

/** Trade waits for visitors' own wallets: it says what's coming, with a Soon mark. */
const NAV: { href: string; label: string; icon: Icon; soon?: boolean }[] = [
  { href: "/", label: "Overview", icon: HouseIcon },
  { href: "/books", label: "Strategies", icon: StrategyIcon },
  { href: "/positions", label: "Positions", icon: CoinsIcon },
  { href: "/screener", label: "Screener", icon: ShieldCheckIcon },
  { href: "/proofs", label: "Proofs", icon: SealCheckIcon },
  { href: "/run", label: "Run your own", icon: CodeIcon },
  { href: "/trade", label: "Trade", icon: SwapIcon, soon: true },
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

/** Jupiter's logo: the JUP token's image, from CoinGecko like every token logo. */
const JUPITER_LOGO = "https://coin-images.coingecko.com/coins/images/34188/small/jup.png";

/** The logo beside "Swaps quoted by Jupiter". The words name it; if it fails, they stand alone. */
function JupiterMark() {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="lt-foot-mark"
      src={JUPITER_LOGO}
      width={14}
      height={14}
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

const UTC_CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** "Times in UTC · now 07:05:42": the clock every time on the site is written in. */
function UtcClock() {
  const now = useNow();
  return (
    <span>
      <ClockIcon size={14} aria-hidden />
      <span className="lt-foot-long">Times in UTC</span>
      {now > 0 && (
        <>
          <span className="lt-foot-long">· now</span>
          <time dateTime={new Date(now - (now % 1000)).toISOString()}>{UTC_CLOCK.format(now)}</time>
        </>
      )}
      <span className="lt-foot-short" aria-hidden>
        UTC
      </span>
    </span>
  );
}

/**
 * Text that eases to its new width when it changes ("59m ago" to "1h ago"), so the
 * centred line around it glides instead of jumping. It clips while it grows.
 */
function SmoothWidth({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.ceil(entry.borderBoxSize[0].inlineSize)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <span className="lt-smooth-width" style={width === null ? undefined : { width }}>
      <span ref={inner}>{children}</span>
    </span>
  );
}

/**
 * " · 9m ago" after a source's name: when it last answered the backend, counting up.
 * Amber, with an amber dot for the separator, once the backend counts it stale.
 */
function SourceAge({ source, label }: { source?: SourceTime; label?: string }) {
  const now = useNow();
  if (!source || !now) return null;
  return (
    <span className="lt-foot-age" data-stale={source.stale ? "" : undefined}>
      {source.stale ? <i className="lt-foot-dot" aria-hidden /> : <span className="lt-foot-sep">·</span>}
      <SmoothWidth>
        {source.lastOkAt ? (
          <time dateTime={source.lastOkAt} title={`Last answered the backend at ${UTC_CLOCK.format(Date.parse(source.lastOkAt))} UTC`}>
            {label ? <span className="lt-foot-long">{label} </span> : ""}
            {sourceAge(source.lastOkAt, now)}
          </time>
        ) : (
          "no reply yet"
        )}
      </SmoothWidth>
      {source.stale && <span className="lt-sr">, stale</span>}
    </span>
  );
}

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

export function LabShell({ children, tourMedia }: { children: ReactNode; tourMedia: TourMedia }) {
  const data = useLabData();
  const { apiUrl } = labConfig();
  const pathname = usePathname();
  const router = useRouter();
  const status = statusLine(data);

  const [guide, setGuide] = useState({ open: false, step: 0 });
  const [wallet, setWallet] = useState<{ open: boolean; intent: FollowIntent | null }>({ open: false, intent: null });
  const [alerts, setAlerts] = useState<{ open: boolean; bookId: string | null }>({ open: false, bookId: null });
  // The bot's wallet in view, Paper or Live, for every page; the banner speaks for it.
  const [storedView, setView] = useStored("lab:view");
  const view: WalletView = storedView === "live" ? "live" : "paper";
  const shown = useMemo(() => forView(data, view), [data, view]);
  const banner = data.status === "sample" ? "sample" : view;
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
    startPaper: () => {
      // A setup that already ran to the end starts over; one part-way picks up where it was.
      if (readPaper().positions.some((p) => p.status === "closed")) resetPaper();
      else setPaperSetup(true);
      // The quick tour starts with it: pages not reached yet stay blurred until their turn.
      updateJourney(startJourney);
      // On the Trade page the setup card leads: its first step opens the wallet list.
      router.push("/trade");
    },
    startTour: (restart = false) => {
      updateJourney((s) => (restart ? startJourney({ ...s, ended: true }) : startJourney(s)));
      const step = currentStep(readJourney());
      if (!step) return;
      // Started by a click, so its voice note may play with sound.
      speak(step, tourMedia);
      updateJourney((s) => showStep(s, step.id));
      const href = stepHref(step, { sample: data.status === "sample", firstBook: data.books[0]?.id });
      if (href && href !== pathname) router.push(href);
    },
  };
  // The next step's page carries a dot in the dock.
  const journey = useJourney();
  const tourNext = journey.started && !journey.ended ? currentStep(journey) : null;
  const tourHref = tourNext?.href ? (tourNext.href.startsWith("/books") ? "/books" : tourNext.href) : null;
  const finishIntro = () => {
    setIntroSeen("done");
    setReplay(0);
    // The tour replaces the overview's "New here?" tip.
    writeStore("local", "lab:guide-card", "closed");
    focusAfterIntro.current = true;
  };

  return (
    <LabDataContext.Provider value={shown}>
      <WalletProvider apiUrl={apiUrl}>
        <ShellContext.Provider value={actions}>
        <TourMediaProvider value={tourMedia}>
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
                <div className="lt-top-actions">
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
                  <WalletSwitch view={view} onChange={setView} />
                  <GithubLink />
                </div>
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
                  <Suspense fallback={<Skeleton />}>
                    <TourGate>{children}</TourGate>
                  </Suspense>
                )}
              </main>
            </div>

            {/* The site's navigation: a dock that stays at the bottom of every page. */}
            <nav className="lt-dock" aria-label="Main">
              {NAV.map(({ href, label, icon: NavIcon, soon }) => {
                const active = isActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className="lt-dock-item"
                    aria-label={soon ? `${label}, coming soon` : label}
                    aria-current={active ? "page" : undefined}
                    data-tour-next={tourHref === href && !active ? "" : undefined}
                  >
                    <span className="lt-dock-tile">
                      <DockIcon icon={NavIcon} active={active} />
                      {soon && !active && (
                        <span className="lt-dock-soon" aria-hidden>
                          Soon
                        </span>
                      )}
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

            {/* Attributions, source times and the clock: under the dock, at the very bottom of the page. */}
            <footer className="lt-foot">
              <span>
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  <CoinGeckoMark size={14} /> Data by CoinGecko API <ArrowUpRightIcon size={13} />
                </a>
                <SourceAge source={data.sources?.coingecko} />
              </span>
              <span>
                <JupiterMark />
                <span className="lt-foot-long">Swaps quoted by Jupiter</span>
                <SourceAge source={data.sources?.jupiter} label="last quote" />
              </span>
              {data.sources && (
                <span>
                  <SolanaMark size={13} />
                  <span className="lt-foot-long">Solana RPC</span>
                  <SourceAge source={data.sources.rpc} />
                </span>
              )}
              <span>
                <a href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="Open source on GitHub">
                  <GithubMark size={14} /> <span className="lt-foot-long">Open source on GitHub</span> <ArrowUpRightIcon size={13} />
                </a>
              </span>
              <span>
                <span className="lt-foot-long">
                  {view === "live"
                    ? "Live results are small real trades, not a performance claim"
                    : "Paper results are simulated, not a performance claim"}
                </span>
                <span className="lt-foot-short" aria-hidden>
                  {view === "live" ? "Real trades" : "Simulated"}
                </span>
              </span>
              <UtcClock />
            </footer>

            {/* Where the data comes from, in words: a strip along the bottom edge,
                under the dock, until it's dismissed. Phones get the short line. */}
            {noticeShown && (
              <div className={`lt-banner lt-notice ${banner === "sample" ? "warning" : "brand"}`}>
                <p>
                  {banner === "live" ? (
                    <>
                      <strong>Live wallet.</strong>{" "}
                      <span className="lt-notice-full">
                        Real swaps from the bot’s wallet,{" "}
                        <a className="lt-num" href={solscanAccount(LIVE_WALLET)} target="_blank" rel="noreferrer">
                          {shortAddress(LIVE_WALLET)}
                        </a>
                        . Every trade links to Solscan.
                      </span>
                      <span className="lt-notice-short">Swaps on Solscan.</span>
                    </>
                  ) : banner === "sample" ? (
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
                      <strong>Paper wallet.</strong>{" "}
                      <span className="lt-notice-full">
                        Strategies trade on paper; one also trades live from the bot’s wallet. Every live trade links to Solscan.
                      </span>
                      <span className="lt-notice-short">Simulated fills.</span>
                    </>
                  )}
                </p>
                {banner === "paper" && (
                  <a className="lt-text-button" href={solscanAccount(LIVE_WALLET)} target="_blank" rel="noreferrer">
                    Live wallet <ArrowUpRightIcon size={13} aria-hidden />
                  </a>
                )}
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
            <TourCard />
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
          <PaperWalletPrompt />
          {(!hydrated || introOpen) && <Intro key={replay} open={introOpen} onDone={finishIntro} />}
        </TourMediaProvider>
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
