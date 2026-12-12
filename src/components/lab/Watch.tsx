"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { TelegramLogoIcon } from "@phosphor-icons/react/dist/csr/TelegramLogo";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import type { StopScorecard } from "@lab-contract/schemas";
import type { Book, BookId } from "@/lib/lab/mock-data";
import { createLabApi } from "@/lib/lab/api";
import { labConfig } from "@/lib/lab/source";
import { sampleStopScorecard } from "@/lib/lab/stops";
import {
  diffWatch,
  markSeen,
  parseWatch,
  snapshotOf,
  startWatch,
  watchKey,
  type CaseState,
  type Watch,
  type WatchDiff,
  type WatchSnapshot,
} from "@/lib/lab/watch";
import { exitChips } from "@/lib/lab/alerts";
import { useLab, useShell } from "./context";
import { CurveArea } from "./charts";
import { Change, Num, Tag, duration, useHydrated, useNow, useStored, type Tone } from "./ui";
import { ArrowRightMotion, EyeMotion, RotateCwMotion } from "./motion-icons";

const apiUrl = labConfig().apiUrl;

const utc = (at: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(at));

/** The book's stop card now: the dated sample, or the backend's first page. */
async function readCard(bookId: string): Promise<StopScorecard> {
  if (!apiUrl) return sampleStopScorecard(bookId);
  return createLabApi(apiUrl).stopScorecard(bookId, 0);
}

/** The watched strategy on this device, kept apart for sample and live data. */
export function useWatch() {
  const { live, books } = useLab();
  const mode = live ? "live" : "sample";
  const [raw, setRaw] = useStored(watchKey(mode));
  const watch = parseWatch(
    raw,
    books.map((b) => b.id),
  );
  const save = (next: Watch | null) => setRaw(next ? JSON.stringify(next) : null);
  return {
    mode,
    watch,
    save,
    /** Start watching and save what the visitor sees now as the baseline. */
    async start(book: Book) {
      const started = startWatch(book.id, new Date().toISOString());
      save(started);
      try {
        const card = await readCard(book.id);
        save(markSeen(started, snapshotOf(card, book.lastRunAt ?? null, new Date().toISOString())));
      } catch {
        // No baseline yet: the overview card saves one on its next successful read.
      }
    },
    stop: () => save(null),
  };
}

/** Watch a strategy on this device. No wallet, no account. */
export function WatchButton({
  book,
  compact = false,
  iconOnly = false,
}: {
  book: Book;
  compact?: boolean;
  /** Just the eye: for the strategy cards, where the name is already on the card. */
  iconOnly?: boolean;
}) {
  const hydrated = useHydrated();
  const { watch, start, stop } = useWatch();
  const [busy, setBusy] = useState(false);
  const on = hydrated && watch?.bookId === book.id;
  const tip = on ? "Stop watching on this device" : "Save this strategy on this device and see what changed next time";
  return (
    <button
      type="button"
      className={`lt-button small ${iconOnly ? "icon" : ""} ${on ? "on" : ""}`}
      aria-pressed={on}
      aria-label={iconOnly ? `Watch ${book.name} on this device` : undefined}
      disabled={!hydrated || busy}
      title={iconOnly ? (on ? `Stop watching ${book.name}` : `Watch ${book.name} on this device`) : tip}
      onClick={async () => {
        if (on) return stop();
        setBusy(true);
        await start(book);
        setBusy(false);
      }}
    >
      {on ? <CheckIcon size={15} weight="bold" aria-hidden /> : <EyeMotion size={15} />}
      {!iconOnly && (on ? "Watching" : compact ? "Watch" : "Watch on this device")}
    </button>
  );
}

type Read =
  | { state: "loading" }
  | { state: "error"; at: string }
  | { state: "ready"; card: StopScorecard; snapshot: WatchSnapshot };

const CASE_TEXT: Record<CaseState, { label: string; tone: Tone }> = {
  resolved: { label: "graded", tone: "brand" },
  unresolved: { label: "still closing", tone: "warning" },
  incomplete: { label: "incomplete", tone: "neutral" },
};

/**
 * The overview's return card: the watched strategy, what changed since the
 * visitor last looked, and the evidence one click away. A failed read keeps
 * the saved baseline and says when it was taken.
 */
export function WatchCard() {
  const hydrated = useHydrated();
  const { mode, watch, save, stop } = useWatch();
  const { books, bookFor } = useLab();
  const { openAlerts } = useShell();
  const now = useNow();
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ key: string; value: Read } | null>(null);
  const book = watch ? (bookFor(watch.bookId as BookId) ?? null) : null;
  const bookId = book?.id ?? null;
  const lastRunAt = book?.lastRunAt ?? null;
  // Reread when the book completes a run, or on Try again; not on every data poll.
  const key = bookId ? `${mode}:${bookId}:${lastRunAt ?? ""}:${attempt}` : null;

  useEffect(() => {
    if (!key || !bookId) return;
    let live = true;
    readCard(bookId).then(
      (card) => {
        if (!live) return;
        const snapshot = snapshotOf(card, lastRunAt, new Date().toISOString());
        setRead({ key, value: { state: "ready", card, snapshot } });
      },
      () => live && setRead({ key, value: { state: "error", at: new Date().toISOString() } }),
    );
    return () => {
      live = false;
    };
  }, [key, bookId, lastRunAt]);

  const current: Read = read?.key === key && read ? read.value : { state: "loading" };

  // The first successful read after watching becomes the baseline.
  const baseline = watch && !watch.seen && read?.key === key && read.value.state === "ready" ? read.value.snapshot : null;
  useEffect(() => {
    if (baseline && watch) save(markSeen(watch, baseline));
  }, [baseline, watch, save]);

  if (!hydrated) return null;
  if (!watch || !book) return <StrategyCards books={books} />;

  const diff: WatchDiff | null =
    current.state === "ready" && watch.seen ? diffWatch(watch.seen, current.snapshot, current.card) : null;
  const seenAt = watch.seen?.at ?? watch.since;
  const href = `/books/${book.id}#stops`;

  return (
    <section className={`lt-watch ${diff?.changed ? "changed" : ""}`} aria-label={`Watching ${book.name}`}>
      <header className="lt-watch-head">
        <span className="lt-watch-icon">
          <EyeIcon size={20} weight="duotone" aria-hidden />
        </span>
        <div>
          <small>Watching on this device{mode === "sample" ? " · sample data" : ""}</small>
          <strong>{book.name}</strong>
        </div>
        <span className="lt-watch-since">
          {current.state === "ready" && !watch.seen ? "Baseline saved now" : `Last looked ${now ? `${duration(now - Date.parse(seenAt))} ago` : utc(seenAt)}`}
        </span>
        <button type="button" className="lt-icon-button" aria-label={`Stop watching ${book.name}`} onClick={stop}>
          <XIcon size={16} aria-hidden />
        </button>
      </header>

      {current.state === "loading" && <div className="lt-watch-tiles loading" aria-busy="true" />}

      {current.state === "error" && (
        <p className="lt-watch-note warning" role="status">
          <WarningCircleIcon size={17} aria-hidden />
          <span>
            Couldn’t check {book.name} just now. What you saw at {utc(seenAt)} UTC is kept.
          </span>
          <button type="button" className="lt-button small" onClick={() => setAttempt((n) => n + 1)}>
            <RotateCwMotion size={14} /> Try again
          </button>
        </p>
      )}

      {current.state === "ready" && !watch.seen && (
        <p className="lt-watch-note">
          <span>
            {current.snapshot.stops.triggered
              ? `${current.snapshot.stops.triggered} stops so far, ${current.snapshot.stops.over} over budget.`
              : "No stops so far."}{" "}
            Next time you open the Lab, new stops, exits and runs show here.
          </span>
        </p>
      )}

      {current.state === "ready" && watch.seen && diff && (
        <WatchChanges diff={diff} snapshot={current.snapshot} seen={watch.seen} sample={mode === "sample"} bookId={book.id} />
      )}

      <footer className="lt-watch-actions">
        <Link className="lt-button small" href={href}>
          Open stop outcomes <ArrowRightMotion size={14} />
        </Link>
        <button type="button" className="lt-button small" onClick={() => openAlerts(book.id)}>
          <TelegramLogoIcon size={15} weight="fill" aria-hidden /> Telegram alerts
        </button>
        {current.state === "ready" && watch.seen && diff && (diff.changed || diff.ranAt) && (
          <button type="button" className="lt-button small primary" onClick={() => save(markSeen(watch, current.snapshot))}>
            <CheckIcon size={14} weight="bold" aria-hidden /> Mark as seen
          </button>
        )}
      </footer>
    </section>
  );
}

function WatchChanges({
  diff,
  snapshot,
  seen,
  sample,
  bookId,
}: {
  diff: WatchDiff;
  snapshot: WatchSnapshot;
  seen: WatchSnapshot;
  sample: boolean;
  bookId: string;
}) {
  const tiles: { label: string; value: string; sub: string; tone: Tone; from?: number; to?: number }[] = [];
  if (diff.newStops) tiles.push({ label: "New stops", value: `+${diff.newStops}`, sub: `${snapshot.stops.triggered} in total`, tone: "warning" });
  if (diff.newlyClosed)
    tiles.push({ label: "Exits recorded", value: `+${diff.newlyClosed}`, sub: `${snapshot.stops.stillClosing} still closing`, tone: "brand" });
  if (diff.over)
    tiles.push({
      label: "Over budget",
      value: `${diff.over.from} → ${diff.over.to}`,
      sub: diff.over.to > diff.over.from ? "worse than planned" : "fewer than before",
      tone: diff.over.to > diff.over.from ? "negative" : "positive",
      from: diff.over.from,
      to: diff.over.to,
    });
  if (diff.within)
    tiles.push({
      label: "Within budget",
      value: `${diff.within.from} → ${diff.within.to}`,
      sub: "graded exits inside the plan",
      tone: "positive",
      from: diff.within.from,
      to: diff.within.to,
    });
  if (diff.ranAt) tiles.push({ label: "Last run", value: utc(diff.ranAt), sub: "UTC, completed", tone: "neutral" });

  if (!diff.changed)
    return (
      <p className="lt-watch-note quiet">
        <EyeSlashIcon size={17} aria-hidden />
        <span>
          {diff.quiet
            ? `Quiet run at ${utc(diff.ranAt!)} UTC: no new stops or exits.`
            : sample
              ? "No changes. Sample data stays the same between visits."
              : snapshot.lastRunAt
                ? `No changes since you looked. Last completed run ${utc(snapshot.lastRunAt)} UTC.`
                : "No changes since you looked."}{" "}
          Checked {utc(snapshot.at)} UTC.
        </span>
      </p>
    );

  const max = Math.max(1, ...tiles.map((t) => Math.max(t.from ?? 0, t.to ?? 0)));
  return (
    <>
      <ul className="lt-watch-tiles">
        {tiles.map((t) => (
          <li key={t.label} className={`lt-watch-tile ${t.tone}`}>
            <small>{t.label}</small>
            <Num>{t.value}</Num>
            {t.from !== undefined && t.to !== undefined && (
              <span className="lt-watch-bars" aria-hidden>
                <i style={{ width: `${(t.from / max) * 100}%` }} />
                <i style={{ width: `${(t.to / max) * 100}%` }} />
              </span>
            )}
            <span>{t.sub}</span>
          </li>
        ))}
      </ul>
      {diff.cases.length > 0 && (
        <ul className="lt-watch-cases">
          {diff.cases.slice(0, 4).map((c) => (
            <li key={c.positionId}>
              <Link href={`/books/${bookId}?case=${encodeURIComponent(c.positionId)}#stops`}>
                <strong>{c.symbol}</strong>
                <span>{c.from ? `${CASE_TEXT[c.from].label} →` : "new stop ·"}</span>
                <Tag tone={CASE_TEXT[c.to].tone}>{CASE_TEXT[c.to].label}</Tag>
                <ArrowRightIcon size={14} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="lt-watch-fine">
        Since {utc(seen.at)} UTC. Counts cover every stop; the list shows the newest page.
      </p>
    </>
  );
}

/**
 * No watch yet: a small card per strategy, each to watch here or follow on
 * Telegram. Its picture is its own equity curve, so the card shows how the
 * strategy behaves: Calm Rise calm, Trending Control jumpy.
 *
 * The cards sit on a rail that slides sideways once they don't all fit: on
 * a phone, or when there are more strategies. Arrows appear only then.
 */
function StrategyCards({ books }: { books: Book[] }) {
  const { openAlerts } = useShell();
  const { scorecard, equityPoints } = useLab();
  const rail = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const update = () =>
      setEdge({
        start: el.scrollLeft <= 2,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      });
    // The observer also reports once on start, which sets the first state.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);
  const slide = (dir: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".lt-follow-card");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * (card ? card.offsetWidth + 10 : el.clientWidth), behavior: still ? "auto" : "smooth" });
  };
  const sliding = !(edge.start && edge.end);
  return (
    <section className="lt-follow" aria-labelledby="lt-follow-title">
      <header className="lt-follow-head">
        <h2 id="lt-follow-title">Follow a strategy</h2>
        <p>Watch one on this device, or get its trades on Telegram.</p>
        {sliding && (
          <div className="lt-follow-nav">
            <button type="button" className="lt-button small icon" aria-label="Previous strategies" disabled={edge.start} onClick={() => slide(-1)}>
              <CaretLeftIcon size={14} weight="bold" aria-hidden />
            </button>
            <button type="button" className="lt-button small icon" aria-label="Next strategies" disabled={edge.end} onClick={() => slide(1)}>
              <CaretRightIcon size={14} weight="bold" aria-hidden />
            </button>
          </div>
        )}
      </header>
      <div ref={rail} className="lt-follow-cards">
        {books.map((b) => {
          const s = scorecard(b.id);
          const change = s.pot ? (s.net / s.pot) * 100 : 0;
          return (
            <article key={b.id} className="lt-follow-card" aria-labelledby={`lt-follow-${b.id}`}>
              <header className="lt-follow-title">
                <div>
                  <h3 id={`lt-follow-${b.id}`}>{b.name}</h3>
                  <small>{b.kind}</small>
                </div>
                <Change value={change} percent />
              </header>
              <CurveArea
                points={equityPoints(b.id)}
                height={40}
                label={`${b.name} equity, ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(2)}% after costs`}
              />
              <div className="lt-follow-foot">
                <ExitTicker chips={exitChips(b)} />
                <WatchButton book={b} iconOnly />
                <button
                  type="button"
                  className="lt-button small icon primary"
                  aria-label={`Telegram alerts for ${b.name}`}
                  title="Telegram alerts"
                  onClick={() => openAlerts(b.id)}
                >
                  <TelegramLogoIcon size={15} weight="fill" aria-hidden />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/**
 * How a strategy sells, as tags that drift past in one line. The second copy
 * makes the loop seamless and is hidden from screen readers; with reduced
 * motion the tags stand still and wrap.
 */
function ExitTicker({ chips }: { chips: string[] }) {
  return (
    <div className="lt-ticker">
      <ul className="lt-ticker-track" aria-label="How it sells">
        {chips.map((chip) => (
          <li key={chip}>{chip}</li>
        ))}
      </ul>
      <ul className="lt-ticker-track" aria-hidden>
        {chips.map((chip) => (
          <li key={chip}>{chip}</li>
        ))}
      </ul>
    </div>
  );
}
