"use client";

import { createContext, useContext } from "react";
import {
  scorecard as scorecardOf,
  equityPoints as equityPointsOf,
  drawdown as drawdownOf,
  bookFor as bookIn,
  stopPrice as stopPriceIn,
  closesAt as closesAtIn,
  type BookId,
  type Position,
} from "@/lib/lab/mock-data";
import type { LabData } from "@/lib/lab/source";

export const LabDataContext = createContext<LabData | null>(null);

/** The dashboard's data (sample or live) with the fixture helpers bound to it. */
export function useLab() {
  const data = useContext(LabDataContext);
  if (!data) throw new Error("useLab needs <LabShell>");
  const { books, positions, since } = data;
  const end = data.asOf ?? since;
  return {
    ...data,
    live: data.status !== "sample",
    end,
    scorecard: (id?: BookId) => scorecardOf(id, positions, books),
    equityPoints: (id?: BookId) =>
      equityPointsOf(id, positions, books, since, end),
    drawdown: (id?: BookId) => drawdownOf(id, positions, books, since, end),
    bookFor: (id: BookId) => bookIn(id, books),
    /** A position's stored stop and time limit (book changes don't move them). */
    stopPrice: (p: Position) => stopPriceIn(p),
    closesAt: (p: Position) => closesAtIn(p),
  };
}
export type Lab = ReturnType<typeof useLab>;

/** The strategy a visitor chose Follow on, carried through connecting and signing in. */
export type FollowIntent = { bookId: string; bookName: string };

/**
 * Shell actions that views can call: open the guide, the welcome tour, the
 * wallet panel or a strategy's Telegram alerts, or start the paper setup.
 */
export type ShellActions = {
  openGuide: (step?: number) => void;
  openIntro: () => void;
  openWallet: (intent?: FollowIntent) => void;
  openAlerts: (bookId: string) => void;
  /** Go to the Trade desk with the paper setup on, and open the wallet list. */
  startPaper: () => void;
  /** Go to the quick tour's next step; `restart` starts it from the first. */
  startTour: (restart?: boolean) => void;
};
export const ShellContext = createContext<ShellActions>({
  openGuide: () => {},
  openIntro: () => {},
  openWallet: () => {},
  openAlerts: () => {},
  startPaper: () => {},
  startTour: () => {},
});
export const useShell = () => useContext(ShellContext);
