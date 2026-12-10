import { Suspense, lazy, useEffect } from "react";
import type { ReactNode } from "react";
import { useUi, type Screen } from "./ui/store";
import { useGame } from "./ui/hooks";
import { useSettings } from "./lib/settings/store";
import Home from "./ui/screens/Home";
import Runner from "./ui/screens/Runner";
import Report from "./ui/screens/Report";
import Library from "./ui/screens/Library";
import Settings from "./ui/screens/Settings";
import History from "./ui/screens/History";

const Analytics = lazy(() => import("./ui/screens/Analytics"));

const NAV: { id: Screen; label: string }[] = [
  { id: "home", label: "Play" },
  { id: "analytics", label: "Stats" },
  { id: "library", label: "Library" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" },
];

function Deferred({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="label py-10 text-center">Loading…</div>}>{children}</Suspense>;
}

function Flame({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden className={className} fill="currentColor">
      <path d="M12.7 2c.9 3.4-.6 5.3-2.1 6.9-1.6 1.7-2.7 3.1-2.7 5.1A5.9 5.9 0 0 0 13.8 20a6 6 0 0 0 6-6.1c0-4.2-3.4-7-4.7-10.1-.3-.8-.5-1.4-2.4-1.8Z" />
    </svg>
  );
}

export default function App() {
  const { screen, setScreen } = useUi();
  const { game } = useGame();
  const { settings, update } = useSettings();
  const theme = settings.theme ?? "dark";

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="hud-panel sticky top-0 z-20">
        <div className="mx-auto max-w-6xl px-4 py-2.5 flex items-center gap-3">
          <button className="flex items-center gap-2.5" onClick={() => setScreen("home")} aria-label="Set Piece home">
            <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[linear-gradient(140deg,var(--accent),var(--accent-2))] text-[15px] font-bold text-white shadow-[0_6px_20px_-8px_var(--accent)]">
              ◆
            </span>
            <span className="text-left leading-none">
              <span className="block text-[15px] font-semibold tracking-tight">Set Piece</span>
              <span className="hidden sm:block font-mono text-[9px] uppercase tracking-[0.18em] text-ink-faint mt-1">
                English LK · Hessen
              </span>
            </span>
          </button>

          <nav className="ml-auto flex items-center gap-1 rounded-full border border-rule bg-paper-sunk p-1">
            {NAV.map((item) => (
              <button
                key={item.id}
                onClick={() => setScreen(item.id)}
                className={`rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors ${
                  screen === item.id ? "bg-paper text-ink shadow-[inset_0_0_0_1px_var(--line-2)]" : "text-ink-faint hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-2 pl-3 ml-1 border-l border-rule">
            <span className="pill pill-accent">{game.rank.name}</span>
            <span className="font-mono text-[11px] tnum text-ink-soft">{game.xp} XP</span>
            <span className="pill" title="Consecutive practice days">
              <Flame className="text-vermilion" />
              {game.streak}d
            </span>
          </div>

          <button
            className="btn btn-ghost ml-1 h-8 w-8 !px-0"
            onClick={() => update({ theme: theme === "dark" ? "light" : "dark" })}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-6">
        {screen === "home" ? <Home /> : null}
        {screen === "runner" ? <Runner /> : null}
        {screen === "report" ? <Report /> : null}
        {screen === "analytics" ? (
          <Deferred>
            <Analytics />
          </Deferred>
        ) : null}
        {screen === "library" ? <Library /> : null}
        {screen === "history" ? <History /> : null}
        {screen === "settings" ? <Settings /> : null}
      </main>

      <footer className="border-t border-rule mt-8">
        <div className="mx-auto max-w-6xl px-4 py-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
          <span>Local-first · practice marks, not Abitur marks · rubric is a draft until you confirm it</span>
          <span className="font-mono">offline · copy-paste · byok</span>
        </div>
      </footer>
    </div>
  );
}