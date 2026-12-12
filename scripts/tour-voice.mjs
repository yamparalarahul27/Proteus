#!/usr/bin/env node
// Makes the quick tour's voice notes from docs/tour-voiceover.md with macOS's
// `say`, into public/tour/<step>.m4a, levelled with ffmpeg so all eight play
// at the same volume. Each sentence is spoken on its own and the sentences are
// joined with a short pause: given a whole paragraph, the neural voice now and
// then babbles, repeats a word or drops a phrase. It can still slip on a
// single sentence, at random, so every take is checked and a bad one is
// spoken again: one far longer or shorter than its words need, and, when a
// whisper.cpp model is given, one whose transcript doesn't match the sentence.
//
//   TOUR_VOICE_WHISPER=/path/to/ggml-base.en.bin node scripts/tour-voice.mjs
//
//   node scripts/tour-voice.mjs                       all eight, in Aman's voice
//   node scripts/tour-voice.mjs "Aman (English (India))" stops   just one part
//   node scripts/tour-voice.mjs "Daniel"              another installed voice (`say -v '?'`)
//
// A note someone recorded is never overwritten: this script remembers the
// files it made (public/tour/.made-by-say) and skips any other.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const STEPS = ["screen", "market", "compare", "stops", "exits", "proofs", "alerts", "wallet"];
// Apple's neural Indian English male voice. Its premium version comes with
// macOS; System Settings > Accessibility > Spoken Content > Manage Voices.
const VOICE = "Aman (English (India))";
// Words a minute: a little slower than the voice's own pace, for a walkthrough.
const RATE = "178";
// Silence between sentences, in seconds.
const BREATH = 0.3;
// Seconds a word takes at RATE, and how far a take may stray from it.
const PACE = 60 / Number(RATE);
const TAKES = 12;
const WHISPER = process.env.TOUR_VOICE_WHISPER;
if (!WHISPER) console.log("Checking takes by length only. Set TOUR_VOICE_WHISPER to a whisper.cpp model to check their words too.");

const [voice = VOICE, only] = process.argv.slice(2);
if (only && !STEPS.includes(only)) throw new Error(`No step "${only}". Steps: ${STEPS.join(", ")}.`);
const dir = join(process.cwd(), "public", "tour");
const ledger = join(dir, ".made-by-say");

const doc = readFileSync(join(process.cwd(), "docs", "tour-voiceover.md"), "utf8");
const lines = [...doc.matchAll(/^## \d\..*?\n\n> (.+?)\n/gms)].map((m) => m[1]);
if (lines.length !== STEPS.length) throw new Error(`Expected ${STEPS.length} script parts, found ${lines.length}.`);

const made = existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : {};
const tmp = mkdtempSync(join(tmpdir(), "tour-voice-"));
try {
  STEPS.forEach((id, i) => {
    if (only && id !== only) return;
    const file = join(dir, `${id}.m4a`);
    if (existsSync(file) && made[id] !== statSync(file).mtimeMs) {
      console.log(`${id}: kept, it is a recording`);
      return;
    }
    const said = sentences(lines[i]).map((sentence, n) => {
      const raw = join(tmp, `${id}-${n}.aiff`);
      speak(sentence, raw);
      return raw;
    });
    level(said, file);
    made[id] = statSync(file).mtimeMs;
    console.log(`${id}: made with ${voice}`);
  });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
writeFileSync(ledger, JSON.stringify(made, null, 2) + "\n");

// Speaks one sentence into `raw`, again while the take is off: far from the
// length its words need or, with a whisper model, not heard as written.
// After TAKES tries the closest take stays, with a warning.
function speak(sentence, raw) {
  const want = words(sentence);
  const [shortest, longest] = [want.length * PACE * 0.45, want.length * PACE * 1.6 + 0.6];
  const best = join(dirname(raw), "best.aiff");
  let bestScore = -Infinity;
  for (let take = 1; take <= TAKES; take++) {
    execFileSync("say", ["-v", voice, "-r", RATE, "-o", raw, sentence]);
    const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", raw], { encoding: "utf8" }));
    let problem = seconds < shortest || seconds > longest ? `ran ${seconds.toFixed(1)}s, expected ${shortest.toFixed(1)}–${longest.toFixed(1)}s` : "";
    let score = problem ? -Infinity : 0;
    if (!problem && WHISPER) {
      const got = words(transcribe(raw));
      const same = common(want, got);
      const [missed, extra] = [want.length - same, got.length - same];
      score = same - extra;
      // A name or two may be misheard (Solflare as "sulphur"); babble adds words.
      if (missed > Math.max(2, Math.round(want.length * 0.12)) || extra > Math.max(2, Math.round(want.length * 0.15))) {
        problem = `was heard as "${got.join(" ")}"`;
      }
    }
    if (!problem) return;
    if (score > bestScore) [bestScore] = [score, copyFileSync(raw, best)];
    console.log(`  take ${take} of "${sentence.slice(0, 40)}…" ${problem}: again`);
  }
  if (bestScore === -Infinity) throw new Error(`The voice kept garbling "${sentence}". Try again, or reword it.`);
  copyFileSync(best, raw);
  console.warn(`  kept the closest take of "${sentence}": listen to it`);
}

function transcribe(raw) {
  const wav = raw.replace(/\.aiff$/, ".wav");
  ffmpeg(["-y", "-i", raw, "-af", "apad=pad_dur=0.5", "-ar", "16000", "-ac", "1", wav]);
  const run = spawnSync("whisper-cli", ["-m", WHISPER, "-f", wav, "-mc", "0", "-nt", "-np"], { encoding: "utf8" });
  if (run.error || run.status !== 0) throw new Error(`whisper-cli could not check a take: ${run.error?.message ?? run.stderr}`);
  return run.stdout;
}

// Lower-case words, digits spelled out and contractions opened, so a
// transcript compares with its text.
function words(text) {
  const digits = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return text
    .toLowerCase()
    .replace(/\d/g, (d) => ` ${digits[Number(d)]} `)
    .replace(/['’](re|ll|ve|m|d)\b/g, (_, end) => ` ${{ re: "are", ll: "will", ve: "have", m: "am", d: "would" }[end]}`)
    .replace(/n['’]t\b/g, " not")
    .replace(/['’]/g, "")
    .replace(/[^a-z]+/g, " ")
    .split(" ")
    .filter(Boolean);
}

// How many words two lists share in order (longest common subsequence).
function common(a, b) {
  const row = new Array(b.length + 1).fill(0);
  for (const word of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = word === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = above;
    }
  }
  return row[b.length];
}

// A part's sentences, split after . ? or ! followed by a space.
function sentences(text) {
  return text.split(/(?<=[.?!])\s+/).filter(Boolean);
}

// Joins the sentences with a breath between them, then two-pass loudness
// levelling to -16 LUFS, a little silence at each end, and 48 kHz mono AAC
// that starts playing before it has fully loaded.
function level(parts, out) {
  const inputs = parts.flatMap((part) => ["-i", part]);
  const join = parts.map((_, n) => `[${n}]apad=pad_dur=${n < parts.length - 1 ? BREATH : 0}[s${n}]`).join(";");
  const all = `${join};${parts.map((_, n) => `[s${n}]`).join("")}concat=n=${parts.length}:v=0:a=1,adelay=150,apad=pad_dur=0.35`;
  const target = "I=-16:TP=-1.5:LRA=11";
  const probe = ffmpeg([...inputs, "-filter_complex", `${all},loudnorm=${target}:print_format=json`, "-f", "null", "-"]);
  const m = JSON.parse(probe.slice(probe.lastIndexOf("{"), probe.lastIndexOf("}") + 1));
  const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
  ffmpeg([
    "-y", ...inputs,
    "-filter_complex", `${all},loudnorm=${target}:${measured}:linear=true,aresample=48000`,
    "-ac", "1", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out,
  ]);
}

function ffmpeg(args) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8" });
  if (run.error) throw new Error("ffmpeg is needed to level the notes: brew install ffmpeg");
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stderr;
}
