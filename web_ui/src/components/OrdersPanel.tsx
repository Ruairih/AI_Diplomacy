import { useMemo } from "react";
import { useStore } from "../store";
import { sendOrders } from "../socket";
import { baseProvince, choicesFor, describeChoice, parseOrder } from "../orders";
import { describePhase } from "../format";

export function OrdersPanel() {
  const snapshot = useStore((state) => state.snapshot);
  const mapMeta = useStore((state) => state.mapMeta);
  const draftOrders = useStore((state) => state.draftOrders);
  const setDraftOrder = useStore((state) => state.setDraftOrder);
  const clearDrafts = useStore((state) => state.clearDrafts);
  const selectedLoc = useStore((state) => state.selectedLoc);
  const setSelectedLoc = useStore((state) => state.setSelectedLoc);
  const ordersSubmitted = useStore((state) => state.ordersSubmitted);
  const markOrdersSubmitted = useStore((state) => state.markOrdersSubmitted);

  const pending = snapshot?.pending;
  const pendingOrders = pending?.kind === "orders" ? pending : null;
  const humanPower = snapshot?.human_power;

  const provinceName = (abbr: string) =>
    mapMeta?.provinces[baseProvince(abbr)]?.name ?? abbr;

  const locations = useMemo(
    () => Object.keys(pendingOrders?.possible_orders ?? {}).sort(),
    [pendingOrders],
  );

  if (!humanPower) {
    return (
      <div className="orders">
        <div className="orders__waiting">
          You are observing this campaign — the seven powers order for themselves.
        </div>
      </div>
    );
  }

  if (!pendingOrders) {
    return (
      <div className="orders">
        <div className="orders__waiting">
          {snapshot?.status === "finished"
            ? "The campaign has concluded. Review the ledger below the map."
            : ordersSubmitted
              ? "Orders lodged with the adjudicator. Waiting for the powers to finish."
              : "No orders are due from you right now. The board will call on you when the moment comes."}
        </div>
      </div>
    );
  }

  const phase = describePhase(pendingOrders.phase);
  const possible = pendingOrders.possible_orders;
  const setCount = locations.filter((loc) => draftOrders[loc]).length;
  const buildCount = snapshot?.board?.builds?.[humanPower]?.count ?? 0;
  const adjustmentNote =
    buildCount > 0
      ? `You may build ${buildCount} unit${buildCount === 1 ? "" : "s"} — unset slots are waived.`
      : buildCount < 0
        ? `You must disband ${-buildCount} unit${buildCount === -1 ? "" : "s"}.`
        : "Unset slots are waived.";
  const unsetNote =
    pendingOrders.phase_type === "A"
      ? adjustmentNote
      : pendingOrders.phase_type === "R"
        ? "Unset units are disbanded by the engine."
        : "Unset units hold.";

  const submit = () => {
    const orders = locations
      .map((loc) => draftOrders[loc])
      .filter((order): order is string => Boolean(order));
    if (sendOrders(orders)) markOrdersSubmitted();
  };

  return (
    <div className="orders">
      <div className="orders__head">
        <h2 className="rule-label" style={{ flex: 1 }}>
          {phase.title} · {phase.kind}
        </h2>
        <span className="orders__count">
          {setCount}/{locations.length}
        </span>
      </div>

      <div className="orders__list">
        {locations.map((loc) => {
          const choices = choicesFor(possible, loc);
          const chosen = draftOrders[loc];
          const chosenParsed = chosen ? parseOrder(chosen) : null;
          const first = choices[0]?.parsed;
          const unitLabel =
            first?.kind === "build" || first?.kind === "waive"
              ? "Build"
              : `${first?.unitType ?? ""} ${provinceName(loc)}`;
          const selected = selectedLoc === loc;
          return (
            <div
              key={loc}
              className={`orderrow${selected ? " orderrow--selected" : ""}`}
              onClick={() => setSelectedLoc(selected ? null : loc)}
            >
              <div className="orderrow__top">
                <span className="orderrow__unit">
                  {first?.unitType ?? "＋"} {baseProvince(loc)}
                </span>
                <span className="orderrow__prov">{unitLabel === "Build" ? `Build at ${provinceName(loc)}` : provinceName(loc)}</span>
                {chosen && (
                  <button
                    className="orderrow__clear"
                    aria-label={`Clear order for ${provinceName(loc)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setDraftOrder(loc, null);
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className={`orderrow__order${chosen ? "" : " orderrow__order--unset"}`}>
                {chosen && chosenParsed
                  ? `${chosen} — ${describeChoice(chosenParsed, provinceName)}`
                  : "No order yet"}
              </div>
              <select
                className="input"
                style={{ marginTop: 6, width: "100%", fontSize: 12.5, fontFamily: "var(--font-mono)" }}
                value={chosen ?? ""}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => setDraftOrder(loc, event.target.value || null)}
                aria-label={`Order for ${provinceName(loc)}`}
              >
                <option value="">— choose an order —</option>
                {choices.map((choice) => (
                  <option key={choice.raw} value={choice.raw}>
                    {choice.raw} · {describeChoice(choice.parsed, provinceName)}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      <div className="orders__foot">
        <button
          className="btn btn--primary"
          onClick={submit}
          disabled={ordersSubmitted}
        >
          {ordersSubmitted ? "Orders lodged" : `Submit orders — ${phase.title}`}
        </button>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "var(--ivory-faint)" }}>{unsetNote}</span>
          <button className="btn btn--ghost btn--small" onClick={clearDrafts} disabled={ordersSubmitted}>
            Clear all
          </button>
        </div>
      </div>
    </div>
  );
}
