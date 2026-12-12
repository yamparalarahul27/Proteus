"use client";

import { useSyncExternalStore } from "react";

/**
 * The tour's one voice player. It lives outside React so a note keeps
 * playing while the tour moves to another page, and it starts only from a
 * click, so browsers let it play with sound.
 */
export type VoiceNow = { id: string | null; playing: boolean; progress: number };

const IDLE: VoiceNow = { id: null, playing: false, progress: 0 };
export const VOICE_KEY = "lab:tour-voice";

let audio: HTMLAudioElement | null = null;
let now: VoiceNow = IDLE;
const listeners = new Set<() => void>();

function set(next: Partial<VoiceNow>) {
  now = { ...now, ...next };
  listeners.forEach((l) => l());
}

function player() {
  if (audio) return audio;
  const a = new Audio();
  a.preload = "auto";
  a.addEventListener("play", () => set({ playing: true }));
  a.addEventListener("pause", () => set({ playing: false }));
  a.addEventListener("ended", () => set({ playing: false, progress: 1 }));
  a.addEventListener("timeupdate", () => set({ progress: a.duration ? a.currentTime / a.duration : 0 }));
  audio = a;
  return a;
}

/** Voice plays on its own unless it was turned off on this device. */
export const voiceOn = () => {
  try {
    return localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
};

/** Play a step's note, or carry on with it if it is the one already loaded. */
export function playVoice(id: string, src: string) {
  const a = player();
  if (now.id !== id || a.getAttribute("src") !== src) {
    a.src = src;
    set({ id, progress: 0 });
  } else if (a.ended) {
    a.currentTime = 0;
  }
  a.play().catch(() => set({ playing: false }));
}

export const pauseVoice = () => audio?.pause();

export function stopVoice() {
  if (audio && now.id) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  if (now.id !== null || now.playing) set(IDLE);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useVoice = () => useSyncExternalStore(subscribe, () => now, () => IDLE);
