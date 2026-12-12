# Quick tour: voice-over script

One short recording per step of the quick tour, in the order the tour shows them. Each one says what the feature is and why it helps. At a relaxed pace each takes 20 to 30 seconds.

The words are written to be spoken: short sentences, no jargon a new person has to stop on. Change anything that doesn't sound like you. The card's written text stays shorter, so the recording adds to it instead of reading it out.

---

## 1. Why did it buy that token? (Screener)

> This is the screener. Every few minutes, Proteus takes the tokens trending on Solana, from CoinGecko, and runs six safety checks on each one: enough liquidity, real trading volume, a pool that isn't brand new, mint and freeze authority switched off, and prices that agree with each other. Most tokens fail at least one. A strategy can only buy a token that passes all six. So whenever a strategy buys something, this is why. Tap any token to see exactly which checks it passed, and which ones stopped the rest.

## 2. When does anything buy at all? (Market light)

> Before any strategy buys, it looks at this light. It's green, risk on, when SOL is above its three-day average and most of the eligible tokens are up on the day. When it's red, the strategies wait, because buying small tokens in a falling market is how most people lose money. Trending Control ignores the light on purpose, so you can see for yourself whether waiting actually pays.

## 3. Which strategy should I follow? (Strategies, side by side)

> Here are the three strategies, side by side. They trade the same tokens, with the same money, and pay the same costs, so the only difference is their rules. Look at the net result: that's after fees and price impact, what you'd actually have kept. Then look at the worst drop along the way. Pick the one whose rules you trust, not just the one with the biggest number today.

## 4. Does a stop sell where it should? (Fixed-stop outcomes)

> A stop-loss is a promise: if the price falls this far, sell. In a small, fast market the sale can land lower than planned. This panel grades every stop the strategy has hit against the loss it planned when the trade opened. Within budget means the promise held. Over budget means the sale slipped, and you can open it to see by how much and why.

## 5. How do trades end? (Positions)

> Every position here was given three ways out before it was bought: a stop-loss, a trailing stop that follows the price up, and a time limit. The bar on each row shows where the price sits between them right now. Nothing is decided in the moment and nothing is left open-ended. Switch to History to see which exit sold each trade.

## 6. Can I trust these numbers? (Proofs)

> Every result in Proteus comes from one journal: every screen, every entry, every exit. At the end of each day, the whole journal is turned into a single fingerprint and posted on Solana, where nobody can change it, not even us. Open any day and your browser rebuilds that fingerprint from the journal and checks it against the chain. If a single number had been edited, it wouldn't match.

## 7. How do I stay in the loop? (Watch and Telegram)

> You don't need to keep this page open. Tap the bell to watch a strategy on this device, and next time you visit it shows you what changed while you were away. Or tap the Telegram button to get its trades as they happen, wherever you are.

## 8. Ready for the real thing? (Your wallet)

> That's everything. When you're ready, connect your own wallet: Phantom, Solflare or Backpack. It's the same steps you just took on paper. The difference is that the swaps are real, and each one waits for you to sign it in your wallet. Your keys never leave it, and Proteus never holds your money. Start small, and take your time.

---

## Where the files go

Everything goes in `public/tour/`. The app finds files by name, so there is no code to change. While developing, a new file shows up on the next reload; the built site picks up what was there when it was built.

| File | What it is |
| --- | --- |
| `face.jpg` | Your photo, shown round in the tour card's corner and on each blurred page. A square photo works best; `.png`, `.webp` and `.avif` work too. |
| `screen.m4a` … `wallet.m4a` | One voice note per step, named by the step: `screen`, `market`, `compare`, `stops`, `exits`, `proofs`, `alerts`, `wallet`. `.mp3`, `.wav`, `.ogg`, `.webm` and `.aac` work too. |

- The newest file wins. To swap in a new photo, add it as `face-2.jpg` (any name starting with `face`): the small copy of the old photo stays cached for hours, a new name doesn't. For a voice note, just save over it or add it in another format.
- A step with no note stays quiet. Without a photo, the tour's compass stands in for your face.
- Each note plays when its step is shown and stops on Got it, Not now or End tour. The speaker button on the card turns voice off, and the device remembers that.

## The notes now

The notes in `public/tour` are spoken by Aman, Apple's neural Indian English male voice (its premium version comes with macOS), made from the script above by `scripts/tour-voice.mjs` (12 Dec 2026). A recording of this script was tried first and set aside: it carried too much room echo and background noise to clean up.

How they're made:

- Each sentence is spoken on its own, a little slower than the voice's own pace (178 words a minute), and the sentences are joined with a 0.3 s pause. Given a whole paragraph, the neural voice now and then babbles, repeats a word or drops a phrase.
- It can still slip on one sentence, at random, so every take is checked and spoken again if it's off: far longer or shorter than its words need or, with a whisper.cpp model, not transcribed as written.
- Every part is levelled to -16 LUFS so they all play at the same volume.

## Remaking them

After a script change, remake all eight, or one part by its step:

```bash
TOUR_VOICE_WHISPER=/path/to/ggml-base.en.bin node scripts/tour-voice.mjs
```

```bash
TOUR_VOICE_WHISPER=/path/to/ggml-base.en.bin node scripts/tour-voice.mjs "Aman (English (India))" stops
```

It needs `ffmpeg`, and `whisper-cli` with a model to check the words (without one it checks takes by length only). Any other installed voice works too (`say -v '?'`). It never overwrites a note it didn't make, so a recording dropped into `public/tour` stays.

## Recording notes

- A quiet room and a phone held close works fine. Leave half a second of silence at each end.
- Keep each one under 35 seconds. The page waits while you talk, but people don't.
