import { useEffect } from "react";
import { useStore } from "./store";
import { connect, fetchMapMeta } from "./socket";
import { Landing } from "./components/Landing";
import { GameScreen } from "./components/GameScreen";

export default function App() {
  const connected = useStore((state) => state.connected);
  const snapshot = useStore((state) => state.snapshot);
  const toasts = useStore((state) => state.toasts);
  const dismissToast = useStore((state) => state.dismissToast);

  useEffect(() => {
    connect();
    fetchMapMeta();
  }, []);

  let content;
  if (!snapshot) {
    content = (
      <div className="veil">
        <span className="display">{connected ? "Taking our seat…" : "Raising the lamps…"}</span>
        <span style={{ fontSize: 13 }}>
          {connected ? "" : "Connecting to the local game service."}
        </span>
      </div>
    );
  } else if (snapshot.status === "idle") {
    content = <Landing />;
  } else {
    content = <GameScreen />;
  }

  return (
    <>
      {content}
      <div className="toasts">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast${toast.tone === "error" ? " toast--error" : toast.tone === "success" ? " toast--success" : ""}`}
            onClick={() => dismissToast(toast.id)}
            role="status"
          >
            {toast.text}
          </div>
        ))}
      </div>
    </>
  );
}
