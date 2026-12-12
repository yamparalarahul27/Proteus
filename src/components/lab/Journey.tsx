"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  JOURNEY,
  JOURNEY_KEY,
  allDone,
  completeStep,
  currentStep,
  endJourney,
  locked,
  pageOf,
  parseJourney,
  showStep,
  skipPage,
  stepHref,
  stepNumber,
  stepQuestion,
  tuckJourney,
  type JourneyPage,
  type JourneyState,
  type JourneyStep,
} from "@/lib/lab/journey";
import { NO_TOUR_MEDIA, type TourMedia } from "@/lib/lab/tour-media";
import { useLab, useShell } from "./context";
import { VOICE_KEY, pauseVoice, playVoice, stopVoice, useVoice, voiceOn } from "./voice";
import { usePaper } from "./Paper";
import { CornerMosaic, IconSwap, PageUnderBackdrop, useStored, writeStore, type Icon } from "./ui";
import {
  ArrowRightIcon,
  CheckIcon,
  CompassIcon,
  CrosshairIcon,
  PauseIcon,
  PlayIcon,
  SealCheckIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  ShieldCheckIcon,
  StrategyIcon,
  CoinsIcon,
  XIcon,
} from "./icons";

/** The tour's progress on this device, kept in step across tabs. */
export function useJourney(): JourneyState {
  const [raw] = useStored(JOURNEY_KEY);
  return useMemo(() => parseJourney(raw), [raw]);
}
export const readJourney = () => {
  try {
    return parseJourney(localStorage.getItem(JOURNEY_KEY));
  } catch {
    return parseJourney(null);
  }
};
/** Change the tour from the state stored now, so quick clicks never undo each other. */
export function updateJourney(change: (s: JourneyState) => JourneyState) {
  const before = readJourney();
  const next = change(before);
  if (next !== before) writeStore("local", JOURNEY_KEY, JSON.stringify(next));
}

/** The guide's photo and voice notes, found in public/tour on the server. */
const TourMediaContext = createContext<TourMedia>(NO_TOUR_MEDIA);
export const TourMediaProvider = TourMediaContext.Provider;
const useTourMedia = () => useContext(TourMediaContext);

/**
 * A step's voice note plays as the step is shown, unless voice is off on
 * this device. Call it from the click that shows the step: browsers let
 * sound start only from a click.
 */
export function speak(step: JourneyStep, media: TourMedia) {
  const src = media.voice[step.id];
  if (src && voiceOn()) playVoice(step.id, src);
  else stopVoice();
}

/** Go to a step: its page opens, the tour goes there and rings the part that matters. */
function useGoTo() {
  const router = useRouter();
  const pathname = usePathname();
  const { books, status } = useLab();
  const media = useTourMedia();
  return (step: JourneyStep) => {
    speak(step, media);
    updateJourney((s) => showStep(s, step.id));
    const href = stepHref(step, { sample: status === "sample", firstBook: books[0]?.id });
    if (href && href !== pathname) router.push(href);
    else scrollToTarget(step);
  };
}
const targetOf = (step: JourneyStep) => document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
function scrollToTarget(step: JourneyStep) {
  const el = targetOf(step);
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // To the top, under the bar: the most room between it and the tour card below.
  el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
}

/** The traded token's symbol, from the paper trade, for the first question. */
function usePaperToken() {
  const paper = usePaper();
  return paper?.positions[0]?.token.symbol ?? null;
}

/** Eight dots: soft violet for done, solid for the step now, pale for the rest. */
function Dots({ s, current }: { s: JourneyState; current: JourneyStep | null }) {
  return (
    <ol className="lt-tour-dots" aria-label={`${s.done.length} of ${JOURNEY.length} steps done`}>
      {JOURNEY.map((step) => (
        <li
          key={step.id}
          className={s.done.includes(step.id) ? "done" : step.id === current?.id ? "now" : ""}
          aria-hidden
        />
      ))}
    </ol>
  );
}

const PAGE_ICON: Record<JourneyPage, Icon> = {
  screener: ShieldCheckIcon,
  strategies: StrategyIcon,
  positions: CoinsIcon,
  proofs: SealCheckIcon,
};
const PAGE_NAME: Record<JourneyPage, string> = {
  screener: "Screener",
  strategies: "Strategies",
  positions: "Positions",
  proofs: "Proofs",
};

/** The paper setup comes first: the tour waits while it runs. */
const setupRuns = (paper: ReturnType<typeof usePaper>, pathname: string) =>
  !!paper?.setup && (pathname === "/trade" || !paper.positions.some((p) => p.status === "closed"));

/**
 * True on the page where the tour is showing a step: its backdrop is up
 * there, or comes up as the page arrives.
 */
function useSpotlit(s: JourneyState, pathname: string) {
  const { books, status } = useLab();
  const paper = usePaper();
  const step = s.active ? currentStep(s) : null;
  if (!step || step.id !== s.active || !s.started || s.ended || s.tucked) return false;
  if (setupRuns(paper, pathname)) return false;
  const href = stepHref(step, { sample: status === "sample", firstBook: books[0]?.id });
  return href === null || href === pathname;
}

/**
 * A page the tour hasn't reached yet: its title shows, the rest is blurred
 * under a card that offers its step of the tour, or a skip straight to it.
 * A page the tour is showing a step on is told so: it changes under the
 * tour's backdrop, not over it.
 */
export function TourGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const s = useJourney();
  const goTo = useGoTo();
  const token = usePaperToken();
  const media = useTourMedia();
  const [voicePref] = useStored(VOICE_KEY);
  const spotlit = useSpotlit(s, pathname);
  const page = pageOf(pathname);
  if (!page || !locked(s, page)) return <PageUnderBackdrop value={spotlit}>{children}</PageUnderBackdrop>;
  const step = JOURNEY.find((x) => x.page === page)!;
  const PageIcon = PAGE_ICON[page];
  const withVoice = !!media.voice[step.id] && voicePref !== "off";
  return (
    <div className="lt-gated">
      <div className="lt-gated-page" inert>
        {children}
      </div>
      <section className="lt-gate" aria-label={`${PAGE_NAME[page]}: part of the quick tour`}>
        <CornerMosaic seed={stepNumber(step.id)} cols={16} rows={9} />
        <span className="lt-gate-icon">
          <PageIcon size={26} weight="duotone" aria-hidden />
          {media.face && (
            <span className="lt-gate-face">
              <Image src={media.face} alt="" width={30} height={30} sizes="30px" />
            </span>
          )}
        </span>
        <small>
          Quick tour · step {stepNumber(step.id)} of {JOURNEY.length}
          {withVoice && (
            <span className="lt-gate-voice">
              <SpeakerHighIcon size={14} aria-hidden /> with a voice note
            </span>
          )}
        </small>
        <h2>{stepQuestion(step, token)}</h2>
        <p>{step.about}</p>
        <div className="lt-gate-actions">
          <button type="button" className="lt-button primary" onClick={() => goTo(step)}>
            <CompassIcon size={17} aria-hidden /> Quick tour
          </button>
          <button type="button" className="lt-button ghost" onClick={() => updateJourney((x) => skipPage(x, page))}>
            Skip, show me {PAGE_NAME[page]}
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * The tour's one card, above the dock: the next step to take, or the step
 * being shown with its part ringed on the page. It waits while the paper
 * setup is still running, and shrinks to a pill on "Not now".
 */
export function TourCard() {
  const s = useJourney();
  const pathname = usePathname();
  const goTo = useGoTo();
  const token = usePaperToken();
  const paper = usePaper();
  const media = useTourMedia();
  const [voicePref, setVoicePref] = useStored(VOICE_KEY);
  const step = currentStep(s);
  const target = useTarget(s.active && step?.id === s.active ? step : null, pathname);
  const setupRunning = setupRuns(paper, pathname);
  // On a blurred page its own card offers the tour, so this one steps aside.
  const page = pageOf(pathname);
  const hidden = !s.started || s.ended || setupRunning || (!!page && locked(s, page));

  // A note doesn't play on with no card to pause it from.
  useEffect(() => {
    if (hidden) stopVoice();
  }, [hidden]);

  // Clicking the ringed part is doing the step: it counts, and the next one is offered.
  useEffect(() => {
    if (!target.el || !step) return;
    const el = target.el;
    const id = step.id;
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Node && el.contains(e.target)) updateJourney((x) => completeStep(x, id));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [target.el, step]);

  if (hidden) return null;
  const finished = allDone(s);
  const tuck = () => {
    stopVoice();
    updateJourney((x) => tuckJourney(x, true));
  };

  if (s.tucked && !finished)
    return (
      <button type="button" className="lt-tour-pill" onClick={() => updateJourney((x) => tuckJourney(x, false))}>
        <CompassIcon size={16} aria-hidden />
        Quick tour
        <Dots s={s} current={step} />
      </button>
    );

  const showing = !!target.el && s.active === step?.id;
  const hasVoice = !finished && Object.keys(media.voice).length > 0;
  const voiceIsOn = voicePref !== "off";
  const toggleVoice = () => {
    if (voiceIsOn) {
      setVoicePref("off");
      stopVoice();
      return;
    }
    setVoicePref(null);
    const src = showing && step ? media.voice[step.id] : undefined;
    if (src) playVoice(step!.id, src);
  };
  return (
    <>
      {showing && target.rect && (
        <>
          <Shade rect={target.rect} />
          <Ring rect={target.rect} />
        </>
      )}
      <section className={`lt-tour-card${showing ? " showing" : ""}`} aria-label="Quick tour" aria-live="polite">
        <header>
          <TourFace media={media} step={finished ? null : step} showing={showing} finished={finished} />
          <small>{finished ? "Quick tour · done" : `${showing ? "Step" : "Next up · step"} ${stepNumber(step!.id)} of ${JOURNEY.length}`}</small>
          {hasVoice && (
            <button
              type="button"
              className="lt-icon-button"
              aria-pressed={voiceIsOn}
              aria-label="Voice notes"
              title={voiceIsOn ? "Voice on: each step plays its note" : "Voice off"}
              onClick={toggleVoice}
            >
              <IconSwap
                show={voiceIsOn ? "on" : "off"}
                icons={{ on: <SpeakerHighIcon size={16} aria-hidden />, off: <SpeakerSlashIcon size={16} aria-hidden /> }}
              />
            </button>
          )}
          {!finished && (
            <button type="button" className="lt-icon-button" aria-label="Not now" title="Not now" onClick={tuck}>
              <XIcon size={15} aria-hidden />
            </button>
          )}
        </header>
        <Dots s={s} current={step} />
        {finished ? (
          <>
            <strong>You’ve seen all of Proteus</strong>
            <p>Every page is open. The Guide has the tour if you want it again.</p>
            <div className="lt-tour-actions">
              <button
                type="button"
                className="lt-button primary"
                onClick={() => {
                  stopVoice();
                  updateJourney(endJourney);
                }}
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <strong key={step!.id} className="lt-tour-question">
              {stepQuestion(step!, token)}
            </strong>
            {showing && <p>{step!.hint}</p>}
            <div className="lt-tour-actions">
              {showing ? (
                <>
                  <button
                    type="button"
                    className="lt-button primary small"
                    onClick={() => {
                      stopVoice();
                      updateJourney((x) => completeStep(x, step!.id));
                    }}
                  >
                    Got it <ArrowRightIcon size={15} aria-hidden />
                  </button>
                  <button type="button" className="lt-button ghost small" onClick={() => scrollToTarget(step!)}>
                    <CrosshairIcon size={15} aria-hidden /> Find it
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="lt-button primary small" onClick={() => goTo(step!)}>
                    Show me <ArrowRightIcon size={15} aria-hidden />
                  </button>
                  <button type="button" className="lt-button ghost small" onClick={tuck}>
                    Not now
                  </button>
                </>
              )}
              <button
                type="button"
                className="lt-text-button lt-tour-end"
                onClick={() => {
                  stopVoice();
                  updateJourney(endJourney);
                }}
              >
                End tour
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}

/**
 * The guide's face in the card's corner. While a step is shown with a voice
 * note, or a note is still playing, it is the note's play and pause button,
 * ringed by how far the note has got. Without a photo, the tour's compass
 * stands in for it.
 */
function TourFace({
  media,
  step,
  showing,
  finished,
}: {
  media: TourMedia;
  step: JourneyStep | null;
  showing: boolean;
  finished: boolean;
}) {
  const voice = useVoice();
  const src = showing && step ? media.voice[step.id] : undefined;
  // The note playing now, else the shown step's: a note that runs on after its step still has a pause.
  const id = voice.playing ? voice.id : src ? step!.id : null;
  const photo = media.face ? (
    <Image className="lt-tour-face-photo" src={media.face} alt="" width={64} height={64} sizes="64px" />
  ) : (
    <span className="lt-tour-face-photo blank">
      <CompassIcon size={26} aria-hidden />
    </span>
  );

  if (!id) {
    if (!media.face)
      return (
        <span className="lt-tour-mark">
          <IconSwap show={finished ? "done" : "tour"} icons={{ tour: <CompassIcon size={16} />, done: <CheckIcon size={15} weight="bold" /> }} />
        </span>
      );
    return (
      <span className="lt-tour-face">
        {photo}
        {finished && (
          <span className="lt-tour-face-badge">
            <CheckIcon size={11} weight="bold" aria-hidden />
          </span>
        )}
      </span>
    );
  }

  const playing = voice.playing && voice.id === id;
  const progress = voice.id === id ? voice.progress : 0;
  return (
    <button
      type="button"
      className={`lt-tour-face${playing ? " speaking" : ""}`}
      aria-label={playing ? "Pause the voice note" : "Play the voice note"}
      onClick={() => (playing ? pauseVoice() : src && step ? playVoice(step.id, src) : undefined)}
    >
      {photo}
      <svg className="lt-tour-face-ring" viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="24" r="22.5" pathLength={1} />
        <circle cx="24" cy="24" r="22.5" pathLength={1} style={{ strokeDashoffset: 1 - progress }} />
      </svg>
      <span className="lt-tour-face-badge">
        <IconSwap
          show={playing ? "pause" : "play"}
          icons={{ pause: <PauseIcon size={11} weight="fill" aria-hidden />, play: <PlayIcon size={11} weight="fill" aria-hidden /> }}
        />
      </span>
    </button>
  );
}

/**
 * The step's part on the page and where it is now. It is looked up each
 * frame while a step is shown, since pages load, scroll and resize under it,
 * and scrolled into view once when it first appears.
 */
function useTarget(step: JourneyStep | null, pathname: string) {
  const [found, setFound] = useState<{ id: string | null; el: HTMLElement | null; rect: DOMRect | null }>(NONE);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    if (!step) return;
    let frame = 0;
    const tick = () => {
      const el = targetOf(step);
      const rect = el?.getBoundingClientRect() ?? null;
      setFound((f) =>
        f.id === step.id &&
        f.el === el &&
        f.rect?.top === rect?.top &&
        f.rect?.left === rect?.left &&
        f.rect?.width === rect?.width &&
        f.rect?.height === rect?.height
          ? f
          : { id: step.id, el, rect },
      );
      const key = `${step.id}@${pathname}`;
      if (el && scrolled.current !== key) {
        scrolled.current = key;
        scrollToTarget(step);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step, pathname]);
  // Only what was found for this step: none while no step is shown.
  return step && found.id === step.id ? found : NONE;
}
const NONE = { id: null, el: null, rect: null };

const RING_PAD = 6;

/**
 * While a step is shown, the rest of the page dims and softly blurs so its
 * part stands out: four panels blur around it, and a piece the ring's size
 * casts the tint, keeping the ring's rounded corners. It never takes a
 * click, so the page still scrolls and works under it.
 */
function Shade({ rect }: { rect: DOMRect }) {
  const pad = RING_PAD;
  const top = Math.max(0, rect.top - pad);
  const left = Math.max(0, rect.left - pad);
  const bottom = Math.max(top, rect.bottom + pad);
  const right = Math.max(left, rect.right + pad);
  return (
    <div className="lt-tour-shade" aria-hidden>
      <span style={{ top: 0, left: 0, right: 0, height: top }} />
      <span style={{ top: bottom, left: 0, right: 0, bottom: 0 }} />
      <span style={{ top, height: bottom - top, left: 0, width: left }} />
      <span style={{ top, height: bottom - top, left: right, right: 0 }} />
      <i style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
    </div>
  );
}

/** A soft violet ring around the step's part. It never takes a click. */
function Ring({ rect }: { rect: DOMRect }) {
  const pad = RING_PAD;
  return (
    <div
      className="lt-tour-ring"
      aria-hidden
      style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
    />
  );
}

/** In the Guide: the tour's progress, and the way to start, resume or retake it. */
export function GuideTour({ onGo }: { onGo: () => void }) {
  const s = useJourney();
  const { startTour } = useShell();
  const step = currentStep(s);
  const running = s.started && !s.ended && !allDone(s);
  return (
    <section className="lt-guide-tour" aria-label="Quick tour">
      <div>
        <strong>Quick tour</strong>
        <small>
          {running
            ? `${s.done.length} of ${JOURNEY.length} done. Pages open as you reach them.`
            : `${JOURNEY.length} short steps, one feature at a time.`}
        </small>
      </div>
      <Dots s={s} current={running ? step : null} />
      <button
        type="button"
        className="lt-button small"
        onClick={() => {
          startTour(!running);
          onGo();
        }}
      >
        <CompassIcon size={15} aria-hidden />
        {running ? "Resume" : s.started ? "Take it again" : "Start the quick tour"}
      </button>
    </section>
  );
}
