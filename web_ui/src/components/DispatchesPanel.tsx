import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { sendMessages } from "../socket";
import { POWERS } from "../types";
import { capitalOf, describePhase, powerBright, powerTitle } from "../format";

const GLOBAL = "GLOBAL";
const NEAR_BOTTOM_PX = 90;

export function DispatchesPanel() {
  const snapshot = useStore((state) => state.snapshot);
  const liveMessages = useStore((state) => state.liveMessages);
  const outbox = useStore((state) => state.outbox);
  const addToOutbox = useStore((state) => state.addToOutbox);
  const removeFromOutbox = useStore((state) => state.removeFromOutbox);
  const markMessagesSubmitted = useStore((state) => state.markMessagesSubmitted);
  const messagesSubmittedRound = useStore((state) => state.messagesSubmittedRound);
  const pushToast = useStore((state) => state.pushToast);

  const humanPower = snapshot?.human_power ?? null;
  const pending = snapshot?.pending;
  const pendingMessages = pending?.kind === "messages" ? pending : null;

  const [filter, setFilter] = useState<string>("ALL");
  const [recipient, setRecipient] = useState<string>(GLOBAL);
  const [text, setText] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const feedRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevCountRef = useRef(0);

  const others = POWERS.filter((power) => power !== humanPower);

  const filtered = useMemo(() => {
    if (filter === "ALL") return liveMessages;
    if (filter === GLOBAL) return liveMessages.filter((m) => m.recipient === GLOBAL);
    // A power's tab shows everything they said (including broadcasts) and
    // everything addressed to them.
    return liveMessages.filter((m) => m.sender === filter || m.recipient === filter);
  }, [liveMessages, filter]);

  const trackScroll = () => {
    const feed = feedRef.current;
    if (!feed) return;
    const nearBottom =
      feed.scrollHeight - feed.scrollTop - feed.clientHeight < NEAR_BOTTOM_PX;
    atBottomRef.current = nearBottom;
    setAtBottom(nearBottom);
  };

  const jumpToLatest = (smooth = true) => {
    const feed = feedRef.current;
    if (!feed) return;
    feed.scrollTo({ top: feed.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };

  // Auto-scroll only when the reader is already at the latest dispatches (or
  // the newest message is their own). Never yank someone reading history.
  useEffect(() => {
    const added = filtered.length > prevCountRef.current;
    prevCountRef.current = filtered.length;
    if (!added) return;
    const newest = filtered[filtered.length - 1];
    if (atBottomRef.current || (newest && newest.sender === humanPower)) {
      jumpToLatest(false);
    }
  }, [filtered, humanPower]);

  // Start pinned to the latest when the tab (re)opens or the filter changes.
  useEffect(() => {
    jumpToLatest(false);
    trackScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const roundKey = pendingMessages
    ? `${pendingMessages.phase}#${pendingMessages.round_index}`
    : null;
  const alreadySent = roundKey !== null && messagesSubmittedRound === roundKey;

  const pouchFull = pendingMessages
    ? outbox.length >= pendingMessages.max_messages
    : true;

  const addDraft = () => {
    const content = text.trim();
    if (!content || !pendingMessages) return;
    if (pouchFull) {
      pushToast("error", `The pouch holds at most ${pendingMessages.max_messages} dispatches per round.`);
      return;
    }
    addToOutbox(recipient, content);
    setText("");
  };

  const sendPouch = () => {
    if (!pendingMessages || roundKey === null) return;
    if (sendMessages(outbox)) {
      markMessagesSubmitted(roundKey);
    }
  };

  let lastPhase: string | null = null;

  return (
    <div className="wire">
      <div className="wire__filters" role="tablist" aria-label="Dispatch filters">
        {["ALL", GLOBAL, ...others].map((key) => (
          <button
            key={key}
            className={`chip${filter === key ? " chip--on" : ""}`}
            onClick={() => setFilter(key)}
            role="tab"
            aria-selected={filter === key}
          >
            {key !== "ALL" && key !== GLOBAL && (
              <span className="dot" style={{ background: powerBright(key) }} />
            )}
            {key === "ALL" ? "All" : key === GLOBAL ? "Broadcast" : powerTitle(key)}
          </button>
        ))}
      </div>

      <div className="wire__feed" ref={feedRef} onScroll={trackScroll}>
        {filtered.length === 0 && (
          <div className="wire__quiet" style={{ border: "none" }}>
            {humanPower
              ? "No dispatches yet. Negotiation opens at the start of each season."
              : "The wire will fill as the powers negotiate."}
          </div>
        )}
        {filtered.map((message, index) => {
          const own = message.sender === humanPower;
          const routeColor = powerBright(own ? message.recipient : message.sender);
          const showDivider = message.phase !== lastPhase;
          lastPhase = message.phase;
          return (
            <Fragment key={`${message.phase}-${message.time_sent ?? "live"}-${index}`}>
              {showDivider && (
                <div className="wire__divider" role="separator">
                  {describePhase(message.phase).title || message.phase}
                </div>
              )}
              <article
                className={`telegram${own ? " telegram--own" : ""}`}
                style={{ ["--route-color" as string]: routeColor }}
              >
                <div className="telegram__route">
                  <span>
                    FROM <b>{capitalOf(message.sender)}</b> — TO{" "}
                    <b>{message.recipient === GLOBAL ? "ALL STATIONS" : capitalOf(message.recipient)}</b>
                  </span>
                  <span>
                    {message.phase}
                    {typeof message.round_index === "number" ? ` · R${message.round_index + 1}` : ""}
                  </span>
                </div>
                <div className="telegram__body">{message.message}</div>
              </article>
            </Fragment>
          );
        })}
        {!atBottom && filtered.length > 0 && (
          <button className="wire__jump" onClick={() => jumpToLatest()}>
            ↓ Latest dispatches
          </button>
        )}
      </div>

      {humanPower && pendingMessages && !alreadySent && (
        <div className="wire__composer">
          <div className="rule-label">
            Round {pendingMessages.round_index + 1} of {pendingMessages.max_rounds} · the pouch
          </div>
          {outbox.length > 0 && (
            <div className="wire__pouch">
              {outbox.map((item, index) => (
                <div key={index} className="pouchitem">
                  <b style={{ color: powerBright(item.recipient) }}>
                    {item.recipient === GLOBAL ? "ALL" : item.recipient.slice(0, 3)}
                  </b>
                  <span>{item.content}</span>
                  <button
                    className="orderrow__clear"
                    aria-label="Remove dispatch"
                    onClick={() => removeFromOutbox(index)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="wire__composer-row">
            <select
              className="input"
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
              aria-label="Recipient"
            >
              <option value={GLOBAL}>To all stations</option>
              {others.map((power) => (
                <option key={power} value={power}>
                  To {capitalOf(power)}
                </option>
              ))}
            </select>
            <textarea
              className="input"
              placeholder="Compose a dispatch… (Enter to add)"
              value={text}
              rows={2}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  addDraft();
                }
              }}
            />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn--small" onClick={addDraft} disabled={!text.trim() || pouchFull}>
              Add to pouch
            </button>
            <div style={{ flex: 1 }} />
            <button className="btn btn--primary btn--small" onClick={sendPouch}>
              {outbox.length > 0
                ? `Send ${outbox.length} dispatch${outbox.length === 1 ? "" : "es"}`
                : "Send nothing this round"}
            </button>
          </div>
        </div>
      )}

      {humanPower && pendingMessages && alreadySent && (
        <div className="wire__quiet">Dispatches handed to the courier — the wire hums…</div>
      )}
      {humanPower && !pendingMessages && (
        <div className="wire__quiet">
          {snapshot?.activity?.startsWith("Negotiation")
            ? "The powers are composing their replies — the wire reopens for the next round shortly…"
            : "The wire opens during negotiations at the start of each season."}
        </div>
      )}
    </div>
  );
}
