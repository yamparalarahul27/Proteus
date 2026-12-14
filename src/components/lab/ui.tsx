"use client";

import {
  ViewTransition,
  createContext,
  memo,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";
import { pct, signedUsd } from "@/lib/lab/mock-data";
import { markLetter } from "@/lib/lab/token-mark";
import { CheckIcon, CopyIcon, InfoIcon, MagnifyingGlassIcon, XIcon } from "./icons";

export type Icon = ComponentType<{
  size?: number;
  weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
  className?: string;
  "aria-hidden"?: boolean;
}>;
export type Tone = "neutral" | "positive" | "negative" | "warning" | "brand";

/* ------------------------------------------------------------ small parts */

/** A rounded tag. Tone carries meaning; the icon is optional. */
export function Tag({
  children,
  tone = "neutral",
  icon: TagIcon,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  icon?: Icon;
  title?: string;
}) {
  return (
    <span className={`lt-tag ${tone}`} title={title}>
      {TagIcon && <TagIcon size={13} weight="bold" aria-hidden />}
      {children}
    </span>
  );
}

/** Numbers use the mono face so columns line up. */
export function Num({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={`lt-num ${className}`}>{children}</span>;
}

export function Change({
  value,
  percent = false,
  className = "",
}: {
  value: number;
  percent?: boolean;
  className?: string;
}) {
  if (!Number.isFinite(value))
    return <span className={`lt-num ${className}`}>n/a</span>;
  return (
    <span
      className={`lt-num ${value < 0 ? "lt-neg" : value > 0 ? "lt-pos" : ""} ${className}`}
    >
      {percent ? pct(value) : signedUsd(value)}
    </span>
  );
}

/** Token icon: the token's own logo when the data carries one, else the fallback mark. */
export function TokenMark({
  symbol,
  image,
  size = 28,
}: {
  symbol: string;
  image?: string | null;
  size?: number;
}) {
  // The URL that failed to load, so a new URL for the token gets a fresh try.
  const [failed, setFailed] = useState<string | null>(null);
  if (image && failed !== image)
    return (
      // Token logos come from arbitrary hosts; next/image would need each one allow-listed.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="lt-mark"
        src={image}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(image)}
      />
    );
  return (
    <FallbackMark
      symbol={symbol}
      style={{ width: size, height: size, fontSize: size * 0.44 }}
    />
  );
}

/** The shared coin shape with the symbol's first letter on it. */
export function FallbackMark({
  symbol,
  className = "lt-mark",
  style,
}: {
  symbol: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={`${className} lt-fallback-mark`} aria-hidden style={style}>
      {markLetter(symbol)}
    </span>
  );
}

export function TokenName({
  symbol,
  name,
  sub,
  image,
  size,
}: {
  symbol: string;
  name?: string;
  sub?: ReactNode;
  image?: string | null;
  size?: number;
}) {
  return (
    <span className="lt-token">
      <TokenMark symbol={symbol} image={image} size={size} />
      <span>
        <strong>{symbol}</strong>
        {(sub ?? name) && <small>{sub ?? name}</small>}
      </span>
    </span>
  );
}

/* ----------------------------------------------------------------- layout */

/** How far the purple band runs below a page title, in px. */
const BAND_BELOW_TITLE = 20;

/**
 * True for a page under a backdrop that dims it (the tour's spotlight). Such
 * a page changes in place, under the backdrop: the fade of a route change is
 * drawn above everything on the page, the backdrop included, so the page
 * would show bright for a moment and then snap to dimmed.
 */
export const PageUnderBackdrop = createContext(false);

/** Page content. Enters and leaves with a short fade when the route changes. */
export function Page({
  title,
  sub,
  actions,
  back,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  children: ReactNode;
}) {
  const head = useRef<HTMLElement>(null);
  // The shell's purple band reaches just past this title, whatever its height.
  useLayoutEffect(() => {
    const el = head.current;
    const body = el?.closest<HTMLElement>(".lt-body");
    if (!el || !body) return;
    const fit = () =>
      body.style.setProperty(
        "--lt-band",
        `${Math.round(el.getBoundingClientRect().bottom - body.getBoundingClientRect().top + BAND_BELOW_TITLE)}px`,
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);
  const under = useContext(PageUnderBackdrop);
  // How this page arrives is settled as it mounts: a backdrop that comes up later doesn't replay it.
  const [arrivedUnder] = useState(under);
  return (
    <ViewTransition enter={under ? "none" : "lt-enter"} exit={under ? "none" : "lt-exit"} default="none">
      <div className={`lt-page${arrivedUnder ? " under-backdrop" : ""}`}>
        {back}
        <header className="lt-page-head" ref={head}>
          <div>
            <h1>{title}</h1>
            {sub && <p>{sub}</p>}
          </div>
          {actions && <div className="lt-page-actions">{actions}</div>}
        </header>
        {children}
      </div>
    </ViewTransition>
  );
}

/**
 * Icons that stand in for one another in one spot: a copy icon that becomes a
 * check, a spinner that becomes the result. All of them sit stacked in place;
 * the one named by `show` is visible. On a change the old icon blurs, fades
 * and shrinks away while the new one comes in the same way reversed, in step,
 * so the swap reads as one motion. Nothing plays when the page first draws.
 */
export function IconSwap({
  show,
  icons,
  className = "",
}: {
  show: string;
  icons: Record<string, ReactNode>;
  className?: string;
}) {
  return (
    <span className={`lt-swap ${className}`} aria-hidden>
      {Object.entries(icons).map(([key, icon]) => (
        <span key={key} className="lt-swap-item" data-shown={key === show ? "" : undefined}>
          {icon}
        </span>
      ))}
    </span>
  );
}

/** A 0–1 value fixed by a square's place, the same on the server and in every browser. */
function squareNoise(col: number, row: number, seed: number) {
  let h = Math.imul(col + 1, 374761393) ^ Math.imul(row + 1, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * A corner of small squares in the card's colour (`currentColor`), solid near
 * the corner and thinning out towards the middle of the card, some squares
 * lighter than their neighbours. `seed` changes the pattern, so cards side by
 * side don't repeat each other. Decoration only.
 */
export function CornerMosaic({
  seed = 1,
  cols = 21,
  rows = 13,
  cell = 10,
  className = "",
}: {
  seed?: number;
  cols?: number;
  rows?: number;
  cell?: number;
  className?: string;
}) {
  const squares: ReactNode[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // col counts from the right edge, row from the top: (0, 0) is the corner.
      const x = col / cols;
      const y = row / rows;
      const reach = Math.max(0, 1 - Math.sqrt(x * x + y * y));
      // A softer falloff than reach squared, so the squares carry further into the card.
      const opacity = 0.72 * reach * Math.sqrt(reach) * (0.3 + 0.7 * squareNoise(col, row, seed));
      if (opacity < 0.04) continue;
      squares.push(
        <rect
          key={`${col}-${row}`}
          x={(cols - 1 - col) * cell + 1}
          y={row * cell + 1}
          width={cell - 2}
          height={cell - 2}
          rx={1.5}
          opacity={(Math.round(opacity * 20) / 20).toFixed(2)}
        />,
      );
    }
  }
  return (
    <svg
      className={`lt-mosaic ${className}`}
      width={cols * cell}
      height={rows * cell}
      viewBox={`0 0 ${cols * cell} ${rows * cell}`}
      fill="currentColor"
      aria-hidden
    >
      {squares}
    </svg>
  );
}

/** Solana's mark at text size, in its purple-to-green gradient. */
export function SolanaMark({ size = "0.82em" }: { size?: number | string }) {
  const id = `lt-sol-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg className="lt-sol-mark" width={size} height={size} viewBox="0 0 398 312" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="312" x2="398" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#9945ff" />
          <stop offset="1" stopColor="#14f195" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        <path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z" />
        <path d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z" />
        <path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z" />
      </g>
    </svg>
  );
}

/** The word Solana with its mark in front, kept on one line. */
export function Solana() {
  return (
    <span className="lt-sol">
      <SolanaMark />
      Solana
    </span>
  );
}

// White arrows drawn inside a 16-unit circle in the word's colour.
const ARROW_UP = "M8 3.4 12.4 8.2H9.55v4.4h-3.1V8.2H3.6z";
const ARROW_DOWN = "M8 12.6 3.6 7.8h2.85V3.4h3.1v4.4h2.85z";

/** The buy or sell arrow in its round badge, drawn in the current text colour. */
export function TradeArrow({ side }: { side: "buy" | "sell" }) {
  return (
    <svg className="lt-trade-arrow" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="8" />
      <path d={side === "buy" ? ARROW_UP : ARROW_DOWN} />
    </svg>
  );
}

function TradeWord({ word }: { word: string }) {
  const side = word.startsWith("buy") ? "buy" : "sell";
  return (
    <span className={`lt-trade-word ${side}`}>
      <TradeArrow side={side} />
      {word}
    </span>
  );
}

/**
 * A sentence with its key words drawn in: Solana gets its mark, "buy" a
 * filled up arrow in green, "sell" a filled down arrow in red. "buy and sell"
 * stays on one line, so the pair never splits. The words stay as text, so
 * screen readers and copy-paste read the plain sentence.
 */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/\b(Solana|buy and sell|buys?|sells?)\b/);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        if (part === "Solana") return <Solana key={i} />;
        if (part === "buy and sell")
          return (
            <span key={i} className="lt-trade-pair">
              <TradeWord word="buy" /> and <TradeWord word="sell" />
            </span>
          );
        return <TradeWord key={i} word={part} />;
      })}
    </>
  );
}

/**
 * Copies an address, hash or command. On success the button itself turns
 * into a green check for a moment, and screen readers hear "Copied".
 */
export function CopyButton({
  value,
  label,
  className = "",
}: {
  value: string;
  /** What is copied, for the button's name: "token address", "hash". */
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className={`lt-copy ${copied ? "done" : ""} ${className}`}
      aria-label={`Copy ${label}`}
      title={copied ? "Copied" : `Copy ${label}`}
      onClick={() => {
        navigator.clipboard?.writeText(value).then(
          () => {
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 1600);
          },
          () => undefined,
        );
      }}
    >
      <IconSwap
        show={copied ? "done" : "copy"}
        icons={{ copy: <CopyIcon size={14} />, done: <CheckIcon size={13} weight="bold" /> }}
      />
      <span className="lt-sr" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}

export function Panel({
  title,
  icon: PanelIcon,
  hint,
  action,
  children,
  className = "",
  id,
  tour,
}: {
  title?: ReactNode;
  icon?: Icon;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  /** Marks the panel as a quick-tour step's part (data-tour). */
  tour?: string;
}) {
  return (
    <section className={`lt-panel ${className}`} id={id} data-tour={tour}>
      {(title || action) && (
        <div className="lt-panel-head">
          <h2>
            {PanelIcon && <PanelIcon size={18} aria-hidden />}
            {title}
            {hint && <InfoTip>{hint}</InfoTip>}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Where a floating tip goes: centred over its anchor and placed against the
 * window, so a box that scrolls or clips can't cut it off. It stays 133px
 * (half a 250px tip and a margin) from the window's edges, and it's gone when
 * anything scrolls, so it never floats away from its anchor.
 */
export function useFloat() {
  const [at, setAt] = useState<CSSProperties | null>(null);
  const hide = () => setAt(null);
  const show = (el: Element) => {
    const box = el.getBoundingClientRect();
    setAt({ left: Math.min(Math.max(box.left + box.width / 2, 133), window.innerWidth - 133), top: box.top });
  };
  const shown = at !== null;
  useEffect(() => {
    if (!shown) return;
    const hide = () => setAt(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [shown]);
  return { at, show, hide };
}

/**
 * Draws a floating tip on the page itself, so a row's transform or a panel's
 * clipping can't move or cut it, inside a root that keeps the lab's styles.
 */
export function FloatLayer({ children }: { children: ReactNode }) {
  return createPortal(<div className="lt-float-root">{children}</div>, document.body);
}

/**
 * A small "i" button with a short explanation. Opens on hover or click. A
 * floating tip is placed against the window and drawn on the page itself, for
 * one inside a box that scrolls, clips or moves (the recent signals strip).
 */
export function InfoTip({
  children,
  label = "What does this mean?",
  floating = false,
}: {
  children: ReactNode;
  label?: string;
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const float = useFloat();
  const shown = floating ? float.at !== null : open;
  const show = (el: HTMLElement) => (floating ? float.show(el) : setOpen(true));
  const hide = () => (floating ? float.hide() : setOpen(false));
  const id = useId();
  const body = (
    <span role="tooltip" id={id} className={`lt-tip-body${floating ? " floating" : ""}`} style={floating ? (float.at ?? undefined) : undefined}>
      {children}
    </span>
  );
  return (
    <span className="lt-tip" onMouseLeave={hide} onKeyDown={(e) => e.key === "Escape" && hide()}>
      <button
        type="button"
        className="lt-tip-button"
        aria-label={label}
        aria-expanded={shown}
        aria-describedby={shown ? id : undefined}
        onClick={(e) => (shown ? hide() : show(e.currentTarget))}
        onMouseEnter={(e) => show(e.currentTarget)}
        onBlur={hide}
      >
        <InfoIcon size={15} aria-hidden />
      </button>
      {shown && (floating ? <FloatLayer>{body}</FloatLayer> : body)}
    </span>
  );
}

export function EmptyState({
  icon: EmptyIcon,
  title,
  children,
  action,
  tone = "neutral",
}: {
  icon: Icon;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={`lt-empty ${tone}`} role="status">
      <span className="lt-empty-icon">
        <EmptyIcon size={24} aria-hidden />
      </span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className="lt-empty-actions">{action}</div>}
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="lt-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="lt-num">{o.count.toLocaleString("en-US")}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Search tokens",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="lt-search">
      <MagnifyingGlassIcon size={17} aria-hidden />
      <span className="lt-sr">{placeholder}</span>
      <input
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/* ------------------------------------------------------------- side panel */

/* One surface at a time on the right: a request that needs an answer (the
   paper wallet's) takes over the open sheet, rather than opening a second
   window on top of it. Each open sheet offers a layer for that. */
const sheetSlots = new Set<HTMLElement>();
const heldSlots = new Set<HTMLElement>();
const sheetListeners = new Set<() => void>();
const sheetsChanged = () => sheetListeners.forEach((listener) => listener());
function subscribeSheets(listener: () => void) {
  sheetListeners.add(listener);
  return () => {
    sheetListeners.delete(listener);
  };
}
function topSheetSlot() {
  let top: HTMLElement | null = null;
  for (const slot of sheetSlots) top = slot;
  return top;
}

/** The open sheet's takeover layer (the newest sheet's), or null when no sheet is open. */
export function useSheetSlot(): HTMLElement | null {
  return useSyncExternalStore(subscribeSheets, topSheetSlot, () => null);
}

/**
 * While `slot` is given, its sheet's own content is set aside: inert, and
 * the sheet can't be closed from under whatever is rendered into the layer.
 */
export function useSheetHold(slot: HTMLElement | null) {
  useEffect(() => {
    if (!slot) return;
    heldSlots.add(slot);
    sheetsChanged();
    return () => {
      heldSlots.delete(slot);
      sheetsChanged();
    };
  }, [slot]);
}

/** Keeps what it last rendered while `hold` is true, so a closing sheet slides out as it was. */
const Hold = memo(
  function Hold({ children }: { hold: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => next.hold,
);

/**
 * A panel that slides in from the right (a sheet from the bottom on phones).
 * Escape, the close button and the backdrop close it; focus returns to the
 * element that opened it. Its content stays as it was while it slides out.
 * It is drawn above everything else on the page, the dock included.
 */
export function SidePanel({
  open,
  onClose,
  title,
  icon: PanelIcon,
  sub,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: Icon;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  // Stay mounted while the exit animation plays, then unmount.
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setClosing(!open);
  }
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  // What last had focus in the sheet's own content: it gets focus back when a takeover ends.
  const within = useRef<HTMLElement | null>(null);
  const titleId = useId();
  // Its own layer in a page change, so a changing page never animates over it
  // (see "Above a page change" in lab.css). One name per sheet: two can be up at once.
  const layer = `lt-sheet-${useId().replace(/\W/g, "")}`;
  // While open, the takeover layer is on offer; `taken` says something is in it.
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open || !slot) return;
    sheetSlots.add(slot);
    sheetsChanged();
    return () => {
      sheetSlots.delete(slot);
      sheetsChanged();
    };
  }, [open, slot]);
  const taken = useSyncExternalStore(
    subscribeSheets,
    () => slot !== null && heldSlots.has(slot),
    () => false,
  );
  const close = useEffectEvent(() => {
    if (!taken) onClose();
  });

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    within.current = null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const restore = opener.current;
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus();
    };
  }, [open]);

  // When a takeover ends, focus comes back to where it was in the sheet, or to the sheet itself.
  useEffect(() => {
    if (!open || taken) return;
    const back = () => {
      if (within.current?.isConnected) within.current.focus();
      if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    };
    back();
    // Once more a frame later: what was pressed may still be disabled as the takeover ends.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === panel.current) back();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, taken]);

  // Fallback for when no animationend arrives (animations disabled).
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), 320);
    return () => window.clearTimeout(timer);
  }, [closing]);

  if ((!open && !closing) || typeof document === "undefined") return null;
  // At the top of the document, wherever it is declared: a sheet opened from
  // inside a page would otherwise sit under the dock and the notice, which
  // are drawn above the whole page area.
  return createPortal(
    <div className="lt-sheet-root" data-state={open ? "open" : "closing"} style={{ viewTransitionName: layer }}>
      <div className="lt-sheet-backdrop" onClick={taken ? undefined : onClose} aria-hidden />
      <div
        className={`lt-sheet ${wide ? "wide" : ""}`}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && !open) setClosing(false);
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={panel}
        onFocus={(e) => {
          if (!taken && e.target !== e.currentTarget && !slot?.contains(e.target)) within.current = e.target;
        }}
      >
        <Hold hold={!open}>
          <header className="lt-sheet-head" inert={taken}>
            <div>
              <h2 id={titleId}>
                {PanelIcon && <PanelIcon size={20} aria-hidden />}
                {title}
              </h2>
              {sub && <p>{sub}</p>}
            </div>
            <button
              type="button"
              className="lt-icon-button"
              onClick={onClose}
              aria-label="Close panel"
            >
              <XIcon size={18} aria-hidden />
            </button>
          </header>
          <div className="lt-sheet-body" inert={taken}>
            {children}
          </div>
          {footer && (
            <footer className="lt-sheet-foot" inert={taken}>
              {footer}
            </footer>
          )}
        </Hold>
        {/* Empty unless a request has taken the sheet over. */}
        <div className="lt-sheet-over" ref={setSlot} />
      </div>
    </div>,
    document.body,
  );
}

/* --------------------------------------------------------------- storage */

const storeListeners = new Set<() => void>();
function subscribeStore(callback: () => void) {
  storeListeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    storeListeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}
function readStore(kind: "local" | "session", key: string) {
  try {
    return (kind === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
export function writeStore(
  kind: "local" | "session",
  key: string,
  value: string | null,
) {
  try {
    const store = kind === "local" ? localStorage : sessionStorage;
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
  } catch {
    // Private mode or storage disabled: the choice lasts for this page only.
  }
  storeListeners.forEach((l) => l());
}

/**
 * A remembered string (null before hydration and when unset). Reads happen
 * after hydration, so server and client markup match.
 */
export function useStored(
  key: string,
  kind: "local" | "session" = "local",
): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribeStore,
    () => readStore(kind, key),
    () => null,
  );
  return [value, (next) => writeStore(kind, key, next)];
}

/** True once the page has hydrated in the browser. */
export function useHydrated() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
const noopSubscribe = () => () => {};

/* -------------------------------------------------------------- clock */

let now = 0;
let timer: number | undefined;
const clockListeners = new Set<() => void>();
function subscribeClock(callback: () => void) {
  clockListeners.add(callback);
  if (timer === undefined) {
    now = Date.now();
    timer = window.setInterval(() => {
      now = Date.now();
      clockListeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    clockListeners.delete(callback);
    if (!clockListeners.size && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
/** Wall-clock milliseconds, ticking each second. 0 before hydration. */
/** Whether a media query matches, kept in step as the window changes. False on the server. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (change) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", change);
      return () => media.removeEventListener("change", change);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useNow() {
  return useSyncExternalStore(
    subscribeClock,
    () => now,
    () => 0,
  );
}

export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

/* --------------------------------------------------------- URL filters */

/**
 * Filters and the open side panel live in the URL, so links can share them.
 * Native history updates keep the page mounted. Next applies them to
 * useSearchParams inside a transition, which can lag a tap; the local copy
 * shows the change at once until the router catches up.
 */
export function useQueryState() {
  const routed = useSearchParams();
  const pathname = usePathname();
  const [local, setLocal] = useState<URLSearchParams | null>(null);
  const [seen, setSeen] = useState(routed.toString());
  if (routed.toString() !== seen) {
    setSeen(routed.toString());
    // The router may still be replaying earlier writes (fast typing). Hand
    // control back only once it shows the real URL, which is also the case
    // after a link or Back navigation.
    if (routed.toString() === new URLSearchParams(window.location.search).toString())
      setLocal(null);
  }
  const params: Pick<URLSearchParams, "get"> = local ?? routed;
  const write = (next: URLSearchParams) => {
    setLocal(next);
    window.history.replaceState(
      null,
      "",
      `${pathname}${next.size ? `?${next}` : ""}`,
    );
  };
  return {
    params,
    set(updates: Record<string, string | null>) {
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(updates)) {
        if (value && value !== "all") next.set(key, value);
        else next.delete(key);
      }
      write(next);
    },
    reset() {
      write(new URLSearchParams());
    },
  };
}
