import { useStore } from "../store";

const ICONS: Record<string, string> = {
  phase: "❖",
  orders: "✒",
  wire: "⌁",
  seal: "◈",
  system: "·",
};

export function JournalPanel() {
  const journal = useStore((state) => state.journal);

  return (
    <div className="journal" aria-live="polite">
      {journal.length === 0 && (
        <div className="wire__quiet" style={{ border: "none" }}>
          The campaign journal fills as the game unfolds.
        </div>
      )}
      {journal.map((entry) => (
        <div key={entry.id} className="journal__entry">
          <span className="journal__phase">{entry.phase.length >= 6 ? entry.phase : ""}</span>
          <span aria-hidden="true" style={{ color: "var(--brass)" }}>
            {ICONS[entry.icon] ?? "·"}
          </span>
          <span className="journal__text">{entry.text}</span>
        </div>
      ))}
    </div>
  );
}
