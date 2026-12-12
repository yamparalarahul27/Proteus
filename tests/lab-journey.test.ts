import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  JOURNEY,
  allDone,
  completeStep,
  currentStep,
  endJourney,
  freshJourney,
  locked,
  pageOf,
  parseJourney,
  showStep,
  skipPage,
  startJourney,
  stepHref,
  stepQuestion,
  tuckJourney,
} from "../src/lib/lab/journey";
import { SAMPLE_STOP_BOOK } from "../src/lib/lab/stops";
import { NO_TOUR_MEDIA, tourMedia } from "../src/lib/lab/tour-media";
import { readTourMedia } from "../src/lib/lab/tour-media.server";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("JOURNEY-001 eight steps in the order a new person needs them, one question each", () => {
  assert.deepEqual(
    JOURNEY.map((s) => s.id),
    ["screen", "market", "compare", "stops", "exits", "proofs", "alerts", "wallet"],
  );
  assert.equal(new Set(JOURNEY.map((s) => s.target)).size, JOURNEY.length);
  for (const s of JOURNEY) {
    assert.match(s.question, /\?$/, s.id);
    assert.ok(s.hint.length > 20 && s.hint.length < 140, `${s.id}: one short sentence or two`);
    // A blurred page says what is on it.
    if (s.page) assert.ok(s.about, s.id);
  }
  // Every blurred page belongs to exactly one step.
  assert.deepEqual(
    JOURNEY.filter((s) => s.page).map((s) => s.page),
    ["screener", "strategies", "positions", "proofs"],
  );
});

test("JOURNEY-002 before the tour starts, and after it ends, nothing is blurred", () => {
  const fresh = freshJourney();
  for (const page of ["screener", "strategies", "positions", "proofs"] as const) assert.equal(locked(fresh, page), false);
  const started = startJourney(fresh);
  assert.equal(locked(started, "screener"), true);
  assert.equal(locked(started, "proofs"), true);
  const ended = endJourney(started);
  assert.equal(locked(ended, "screener"), false);
  assert.equal(ended.active, null);
});

test("JOURNEY-003 a page opens when its step is shown or done, or when it is skipped", () => {
  const s = startJourney(freshJourney());
  // Quick tour: the step is shown, its page opens, its part will be ringed.
  const shown = showStep(s, "compare");
  assert.equal(shown.active, "compare");
  assert.equal(locked(shown, "strategies"), false);
  assert.equal(locked(shown, "positions"), true);
  // Skip: the page opens, the step stays to do.
  const skipped = skipPage(s, "positions");
  assert.equal(locked(skipped, "positions"), false);
  assert.equal(skipped.done.includes("exits"), false);
  assert.equal(skipPage(skipped, "positions"), skipped);
  // Done by doing it.
  const done = completeStep(s, "screen");
  assert.equal(locked(done, "screener"), false);
});

test("JOURNEY-004 one step at a time: the one shown, else the first not done", () => {
  let s = startJourney(freshJourney());
  assert.equal(currentStep(s)?.id, "screen");
  s = completeStep(showStep(s, "screen"), "screen");
  assert.equal(s.active, null);
  assert.equal(currentStep(s)?.id, "market");
  // Steps taken out of order (from a blurred page) count, and the next stays the first not done.
  s = completeStep(showStep(s, "proofs"), "proofs");
  assert.equal(currentStep(s)?.id, "market");
  assert.equal(currentStep(showStep(s, "alerts"))?.id, "alerts");
  // Completing twice changes nothing.
  assert.equal(completeStep(s, "proofs"), s);
  for (const step of JOURNEY) s = completeStep(s, step.id);
  assert.equal(allDone(s), true);
  assert.equal(currentStep(s), null);
});

test("JOURNEY-005 starting picks up a tour in progress; an ended tour starts over", () => {
  const going = completeStep(startJourney(freshJourney()), "screen");
  assert.equal(startJourney(going), going);
  const again = startJourney(endJourney(going));
  assert.deepEqual(again, { ...freshJourney(), started: true });
  // "Not now" tucks the card; showing a step brings it back.
  assert.equal(tuckJourney(going, true).tucked, true);
  assert.equal(showStep(tuckJourney(going, true), "market").tucked, false);
});

test("JOURNEY-006 stored progress is read defensively", () => {
  assert.deepEqual(parseJourney(null), freshJourney());
  assert.deepEqual(parseJourney("not json"), freshJourney());
  assert.deepEqual(parseJourney(JSON.stringify({ v: 2, started: true })), freshJourney());
  const s = parseJourney(
    JSON.stringify({ v: 1, started: true, done: ["screen", "nope"], open: ["proofs", "elsewhere"], active: "gone", tucked: 1 }),
  );
  assert.deepEqual(s, { v: 1, started: true, ended: false, done: ["screen"], open: ["proofs"], active: null, tucked: false });
});

test("JOURNEY-007 paths map to their blurred page, and steps go where their part is", () => {
  assert.equal(pageOf("/screener"), "screener");
  assert.equal(pageOf("/books"), "strategies");
  assert.equal(pageOf("/books/calm-rise"), "strategies");
  assert.equal(pageOf("/positions"), "positions");
  assert.equal(pageOf("/proofs"), "proofs");
  assert.equal(pageOf("/"), null);
  assert.equal(pageOf("/trade"), null);
  const stops = JOURNEY.find((s) => s.id === "stops")!;
  // Sample data has stop outcomes only on the walkthrough's strategy; live data grades them all.
  assert.equal(stepHref(stops, { sample: true, firstBook: "calm-rise" }), `/books/${SAMPLE_STOP_BOOK}`);
  assert.equal(stepHref(stops, { sample: false, firstBook: "book-a" }), "/books/book-a");
  assert.equal(stepHref(stops, { sample: false, firstBook: undefined }), "/books");
  assert.equal(stepHref(JOURNEY.find((s) => s.id === "market")!, { sample: true, firstBook: undefined }), "/");
  assert.equal(stepHref(JOURNEY.find((s) => s.id === "wallet")!, { sample: true, firstBook: undefined }), null);
  const screen = JOURNEY[0];
  assert.equal(stepQuestion(screen, "MOSS"), "Why did it buy MOSS?");
  assert.equal(stepQuestion(screen, null), "Why does a strategy buy a token?");
});

test("JOURNEY-008 every step's part is marked on its page", () => {
  const marks: [string, RegExp][] = [
    ["Screener.tsx", /aria-label="Screened tokens" data-tour="screener"/],
    ["Overview.tsx", /title="Market"\s*tour="market"/],
    ["Strategies.tsx", /<Panel title="Side by side" icon=\{ScalesIcon\} tour="compare">/],
    ["StopOutcomes.tsx", /id="stops"\s*tour="stops"/],
    ["Positions.tsx", /data-tour="positions"/],
    ["Proofs.tsx", /<Panel title="Days" icon=\{SealCheckIcon\} tour="proofs">/],
    ["Watch.tsx", /className="lt-follow" aria-labelledby="lt-follow-title" data-tour="follow"/],
    ["Wallet.tsx", /data-tour="wallet"/],
  ];
  for (const [file, mark] of marks) assert.match(read(`src/components/lab/${file}`), mark, file);
  assert.match(read("src/components/lab/ui.tsx"), /<section className=\{`lt-panel \$\{className\}`\} id=\{id\} data-tour=\{tour\}>/);
});

test("JOURNEY-009 the tour starts with the paper setup, waits while it runs, and takes over at its end", () => {
  const shell = read("src/components/lab/LabShell.tsx");
  assert.match(shell, /else setPaperSetup\(true\);\s*\/\/[^\n]*\n\s*updateJourney\(startJourney\);/);
  assert.match(shell, /<TourGate>\{children\}<\/TourGate>/);
  assert.match(shell, /<TourCard \/>/);
  assert.match(shell, /data-tour-next=\{tourHref === href && !active \? "" : undefined\}/);
  const journey = read("src/components/lab/Journey.tsx");
  assert.match(journey, /const setupRuns = [^\n]*=>\s*!!paper\?\.setup && \(pathname === "\/trade" \|\| !paper\.positions\.some/);
  assert.match(journey, /const setupRunning = setupRuns\(paper, pathname\);/);
  // The blurred page keeps its title, can't be used, and offers the tour or a skip.
  assert.match(journey, /<div className="lt-gated-page" inert>/);
  assert.match(journey, /<CompassIcon size=\{17\} aria-hidden \/> Quick tour/);
  assert.match(journey, /Skip, show me \{PAGE_NAME\[page\]\}/);
  assert.match(read("src/components/lab/lab.css"), /\.lt-gated-page \.lt-page > :not\(\.lt-page-head\) \{\s*filter: blur\(7px\)/);
  // Doing the step counts: a click inside its ringed part.
  assert.match(journey, /if \(e\.target instanceof Node && el\.contains\(e\.target\)\) updateJourney\(\(x\) => completeStep\(x, id\)\);/);
  const paper = read("src/components/lab/Paper.tsx");
  assert.match(paper, /setPaperSetup\(false\);\s*startTour\(\);/);
  assert.match(paper, /Take the quick tour/);
  assert.match(read("src/components/lab/Guide.tsx"), /<GuideTour onGo=\{onClose\} \/>/);
});

test("JOURNEY-010 the guide's photo and voice notes are found by name in public/tour", () => {
  const t = Date.UTC(2026, 11, 12);
  const media = tourMedia([
    { name: "face.jpg", mtimeMs: t },
    { name: "face-2.PNG", mtimeMs: t + 1000 },
    { name: "screen.m4a", mtimeMs: t },
    { name: "screen.mp3", mtimeMs: t + 5000 },
    { name: "Market.WAV", mtimeMs: t },
    { name: "intro.m4a", mtimeMs: t },
    { name: "notes.txt", mtimeMs: t },
    { name: ".made-by-say", mtimeMs: t },
  ]);
  // The newest photo, by its plain path: Next.js 16 refuses local images with a query string.
  assert.equal(media.face, "/tour/face-2.PNG");
  // The newest note per step, with its time in the address so a new recording is never played from cache.
  assert.equal(media.voice.screen, `/tour/screen.mp3?v=${(t + 5000).toString(36)}`);
  assert.equal(media.voice.market, `/tour/Market.WAV?v=${t.toString(36)}`);
  assert.deepEqual(Object.keys(media.voice).sort(), ["market", "screen"]);
  assert.deepEqual(tourMedia([]), NO_TOUR_MEDIA);
});

test("JOURNEY-011 no tour folder means a quiet tour, not an error", () => {
  const here = process.cwd();
  process.chdir(mkdtempSync(`${tmpdir()}/lab-tour-`));
  try {
    assert.deepEqual(readTourMedia(), NO_TOUR_MEDIA);
  } finally {
    process.chdir(here);
  }
  assert.match(read("src/app/(lab)/layout.tsx"), /<LabShell tourMedia=\{readTourMedia\(\)\}>/);
});

test("JOURNEY-012 a note plays from the click that shows its step, and stops when the step is left", () => {
  const journey = read("src/components/lab/Journey.tsx");
  // Showing a step from the card, a blurred page or the Guide starts its note inside the click.
  assert.match(journey, /return \(step: JourneyStep\) => \{\s*speak\(step, media\);\s*updateJourney\(\(s\) => showStep\(s, step\.id\)\);/);
  assert.match(read("src/components/lab/LabShell.tsx"), /speak\(step, tourMedia\);\s*updateJourney\(\(s\) => showStep\(s, step\.id\)\);/);
  assert.match(journey, /if \(src && voiceOn\(\)\) playVoice\(step\.id, src\);\s*else stopVoice\(\);/);
  // Got it, Not now, End tour and Done each stop it; so does the card going away.
  assert.equal(journey.match(/stopVoice\(\);\n\s*updateJourney\(/g)?.length, 4);
  assert.match(journey, /const tuck = \(\) => \{\s*stopVoice\(\);/);
  assert.match(journey, /if \(hidden\) stopVoice\(\);/);
  // Voice can be turned off, and stays off on this device.
  assert.match(journey, /aria-pressed=\{voiceIsOn\}/);
  assert.match(read("src/components/lab/voice.ts"), /localStorage\.getItem\(VOICE_KEY\) !== "off"/);
  // The face is a real button while a note can play, and says what it does.
  assert.match(journey, /aria-label=\{playing \? "Pause the voice note" : "Play the voice note"\}/);
});

test("JOURNEY-013 a shown step's part stands out: the page around it dims and blurs, and still works", () => {
  const journey = read("src/components/lab/Journey.tsx");
  assert.match(journey, /<Shade rect=\{target\.rect\} \/>\s*<Ring rect=\{target\.rect\} \/>/);
  const css = read("src/components/lab/lab.css");
  // Under the ring, above the page; the card, dock and notice stay above it.
  assert.match(css, /\.lt-tour-shade \{\s*position: fixed;\s*inset: 0;\s*z-index: 56;\s*pointer-events: none;\s*\}/);
  assert.match(css, /\.lt-tour-shade span \{\s*position: absolute;\s*-webkit-backdrop-filter: blur\(5px\);\s*backdrop-filter: blur\(5px\);/);
  // A soft violet tint, not black, cut to the ring's rounded shape.
  assert.match(css, /\.lt-tour-shade i \{\s*position: absolute;\s*border-radius: 18px;\s*box-shadow: 0 0 0 200vmax rgba\(38, 20, 96, 0\.34\);/);
  // Each piece fades in on its own: an ancestor at partial opacity would stop the blur.
  assert.match(css, /\.lt-tour-shade > \* \{\s*animation: lt-shade-in/);
  assert.doesNotMatch(css, /\.lt-tour-shade \{[^}]*animation/);
});

test("JOURNEY-014 a page change stays under what floats over the page, and under the tour's backdrop", () => {
  const css = read("src/components/lab/lab.css");
  // What floats over the page has a layer of its own in a page change, above the changing page.
  const layers = ["lt-top", "lt-gate", "lt-tour-pill", "lt-tour-card", "lt-dock", "lt-notice", "lt-paper-prompt"];
  for (const name of layers) {
    // One element per name: two with the same name would cancel the whole transition.
    assert.equal(css.split(`view-transition-name: ${name};`).length - 1, 1, name);
  }
  assert.match(css, /::view-transition-group\(\.lt-over\) \{\s*animation: none;\s*z-index: 100;/);
  assert.match(css, /::view-transition-group\(\.lt-over-sheet\) \{\s*z-index: 200;/);
  assert.match(css, /::view-transition-group\(\.lt-over-prompt\) \{\s*z-index: 300;/);
  // They are shown live, not as a snapshot that fades: no ghost of the old dock or top bar.
  assert.match(css, /::view-transition-old\(root\),\s*::view-transition-old\(\.lt-over\) \{\s*display: none;/);
  assert.match(css, /::view-transition-new\(root\),\s*::view-transition-new\(\.lt-over\) \{\s*animation: none;/);
  const ui = read("src/components/lab/ui.tsx");
  // Each sheet is named on its own: two can be up at once.
  assert.match(ui, /const layer = `lt-sheet-\$\{useId\(\)\.replace\(\/\\W\/g, ""\)\}`;/);
  assert.match(ui, /className="lt-sheet-root" data-state=\{open \? "open" : "closing"\} style=\{\{ viewTransitionName: layer \}\}/);
  assert.match(css, /\.lt-sheet-root \{\s*view-transition-class: lt-over lt-over-sheet;/);

  // The page a step is shown on changes under the tour's backdrop: the fade of a
  // route change is drawn above the backdrop, and would show the page bright first.
  assert.match(ui, /export const PageUnderBackdrop = createContext\(false\);/);
  assert.match(ui, /const \[arrivedUnder\] = useState\(under\);/);
  assert.match(ui, /<ViewTransition enter=\{under \? "none" : "lt-enter"\} exit=\{under \? "none" : "lt-exit"\} default="none">/);
  assert.match(ui, /className=\{`lt-page\$\{arrivedUnder \? " under-backdrop" : ""\}`\}/);
  assert.match(css, /\.lt-page\.under-backdrop \{\s*animation: lt-fade 0\.24s var\(--ease\);/);
  const journey = read("src/components/lab/Journey.tsx");
  assert.match(journey, /if \(!step \|\| step\.id !== s\.active \|\| !s\.started \|\| s\.ended \|\| s\.tucked\) return false;/);
  assert.match(journey, /return href === null \|\| href === pathname;/);
  assert.match(journey, /return <PageUnderBackdrop value=\{spotlit\}>\{children\}<\/PageUnderBackdrop>;/);
});
