import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ProviderSettings, Rubric, Settings } from "../types";
import { DEFAULT_RUBRIC, sanitiseRubric } from "../grade/rubric";

export const DEFAULT_PROVIDER: ProviderSettings = {
  provider: "openrouter",
  model: "",
  apiKey: "",
  sessionOnly: true,
  temperature: 0.2,
};

export function defaultSettings(): Settings {
  return {
    rubric: sanitiseRubric(DEFAULT_RUBRIC),
    provider: { ...DEFAULT_PROVIDER },
    languageTool: true,
    languageVariant: "en-GB",
    useWorker: true,
    themes: [],
    workIds: [],
    setLength: 6,
    playerName: "",
    theme: "dark",
  };
}

interface SettingsStore {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  updateProvider: (patch: Partial<ProviderSettings>) => void;
  setRubric: (rubric: Rubric) => void;
  resetRubric: () => void;
  resetAll: () => void;
}

/**
 * Settings live in localStorage; a "session only" API key is stripped before
 * writing, so it never touches disk.
 */
export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      settings: defaultSettings(),
      update: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      updateProvider: (patch) =>
        set((s) => ({ settings: { ...s.settings, provider: { ...s.settings.provider, ...patch } } })),
      setRubric: (rubric) => set((s) => ({ settings: { ...s.settings, rubric: sanitiseRubric(rubric) } })),
      resetRubric: () => set((s) => ({ settings: { ...s.settings, rubric: sanitiseRubric(DEFAULT_RUBRIC) } })),
      resetAll: () => set({ settings: defaultSettings() }),
    }),
    {
      name: "set-piece-settings",
      version: 2,
      migrate: (persisted) => {
        const state = persisted as { settings?: Partial<Settings> } | undefined;
        return { settings: { ...defaultSettings(), ...(state?.settings ?? {}) } };
      },
      partialize: (state) => ({
        settings: {
          ...state.settings,
          provider: {
            ...state.settings.provider,
            apiKey: state.settings.provider.sessionOnly ? "" : state.settings.provider.apiKey,
          },
        },
      }),
    }
  )
);