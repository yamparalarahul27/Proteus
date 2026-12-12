"use client";

import {
  ViewTransition,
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
import { usePathname, useSearchParams } from "next/navigation";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { pct, signedUsd } from "@/lib/lab/mock-data";
import { markLetter } from "@/lib/lab/token-mark";
import { CopyMotion } from "./motion-icons";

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

/** Page content. Enters and leaves with a short fade when the route changes. */
/** How far the frost band runs below a page title, in px. */
const BAND_BELOW_TITLE = 20;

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
  // The shell's frost band reaches just past this title, whatever its height.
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
  return (
    <ViewTransition enter="lt-enter" exit="lt-exit" default="none">
      <div className="lt-page">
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
      {copied ? <CheckIcon size={13} weight="bold" aria-hidden /> : <CopyMotion size={14} />}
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
}: {
  title?: ReactNode;
  icon?: Icon;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={`lt-panel ${className}`} id={id}>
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

/** A small "i" button with a short explanation. Opens on click or focus. */
export function InfoTip({
  children,
  label = "What does this mean?",
}: {
  children: ReactNode;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      className="lt-tip"
      onMouseLeave={() => setOpen(false)}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <button
        type="button"
        className="lt-tip-button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        <InfoIcon size={15} aria-hidden />
      </button>
      {open && (
        <span role="tooltip" id={id} className="lt-tip-body">
          {children}
        </span>
      )}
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
  title: string;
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
          {o.count !== undefined && <span className="lt-num">{o.count}</span>}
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

/**
 * A panel that slides in from the right (a sheet from the bottom on phones).
 * Escape, the close button and the backdrop close it; focus returns to the
 * element that opened it.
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
  const titleId = useId();
  const close = useEffectEvent(onClose);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const restore = opener.current;
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus();
    };
  }, [open]);

  // Fallback for when no animationend arrives (animations disabled).
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), 320);
    return () => window.clearTimeout(timer);
  }, [closing]);

  if (!open && !closing) return null;
  return (
    <div className="lt-sheet-root" data-state={open ? "open" : "closing"}>
      <div className="lt-sheet-backdrop" onClick={onClose} aria-hidden />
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
      >
        <header className="lt-sheet-head">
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
        <div className="lt-sheet-body">{children}</div>
        {footer && <footer className="lt-sheet-foot">{footer}</footer>}
      </div>
    </div>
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
