import { create } from "zustand";
import type { GradeMode, SetRecord } from "../lib/types";

export type Screen = "home" | "runner" | "report" | "analytics" | "library" | "settings" | "history";

interface UiStore {
  screen: Screen;
  setId?: string;
  mode: GradeMode;
  /** Task index inside the current set. */
  cursor: number;
  setScreen: (screen: Screen) => void;
  openSet: (set: SetRecord, mode?: GradeMode) => void;
  setMode: (mode: GradeMode) => void;
  setCursor: (cursor: number) => void;
  leaveSet: () => void;
}

export const useUi = create<UiStore>((set) => ({
  screen: "home",
  mode: "offline",
  cursor: 0,
  setScreen: (screen) => set({ screen }),
  openSet: (record, mode) =>
    set((s) => ({ setId: record.id, screen: "runner", cursor: 0, mode: mode ?? s.mode })),
  setMode: (mode) => set({ mode }),
  setCursor: (cursor) => set({ cursor }),
  leaveSet: () => set({ setId: undefined, cursor: 0, screen: "home" }),
}));