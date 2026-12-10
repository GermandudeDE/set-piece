import { useEffect, useState } from "react";
import { workById } from "../content";
import { allBadges, allReports, userPassages } from "../lib/db/db";
import { gameStateFrom } from "../lib/game/xp";
import type { BadgeAward, GameState, GradeReport, Passage } from "../lib/types";

/** Provenance lookup: bundled works (metadata only) plus anything you pasted in. */
export function usePassages(): { byId: (id: string) => Passage | undefined; own: Passage[] } {
  const [own, setOwn] = useState<Passage[]>([]);

  useEffect(() => {
    let alive = true;
    userPassages()
      .then((rows) => {
        if (alive) setOwn(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return { byId: (id: string) => workById(id, own), own };
}

/** XP, rank, streak and badges, recomputed from stored reports. */
export function useGame(): { game: GameState; reports: GradeReport[]; refresh: () => void } {
  const [reports, setReports] = useState<GradeReport[]>([]);
  const [badges, setBadges] = useState<BadgeAward[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([allReports(), allBadges()])
      .then(([r, b]) => {
        if (!alive) return;
        setReports(r);
        setBadges(b);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [tick]);

  return { game: gameStateFrom(reports, badges), reports, refresh: () => setTick((t) => t + 1) };
}

export function useWarmNlp(useWorker: boolean): void {
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      import("../lib/nlp/analyzer")
        .then((m) => (alive ? m.warmNlp({ useWorker }) : undefined))
        .catch(() => undefined);
    }, 600);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [useWorker]);
}