import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import {
  DrawnOrder,
  dressMap,
  paintHighlights,
  paintInfluence,
  paintOrders,
  paintResultMarks,
  paintSupplyCenters,
  paintUnits,
  provinceFromElement,
  unitLocFromElement,
  UnitGlyph,
} from "../mapRender";
import {
  OrderChoice,
  baseProvince,
  choicesFor,
  clickTargets,
  describeChoice,
  ordersForClick,
  parseOrder,
} from "../orders";
import { describePhase } from "../format";

interface PopoverState {
  x: number;
  y: number;
  title: string;
  locKey: string;
  items: OrderChoice[];
}

export function MapBoard() {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewRef = useRef({ x: 0, y: 0, w: 1835, h: 1360 });
  const baseViewRef = useRef({ x: 0, y: 0, w: 1835, h: 1360 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    moved: boolean;
    downTarget: Element | null;
  } | null>(null);
  const [svgReady, setSvgReady] = useState(false);
  const [panning, setPanning] = useState(false);
  const [popover, setPopover] = useState<PopoverState | null>(null);

  const snapshot = useStore((state) => state.snapshot);
  const mapMeta = useStore((state) => state.mapMeta);
  const draftOrders = useStore((state) => state.draftOrders);
  const selectedLoc = useStore((state) => state.selectedLoc);
  const setSelectedLoc = useStore((state) => state.setSelectedLoc);
  const setDraftOrder = useStore((state) => state.setDraftOrder);
  const viewPhase = useStore((state) => state.viewPhase);
  const setViewPhase = useStore((state) => state.setViewPhase);
  const resolution = useStore((state) => state.resolution);
  const resolutionPlaying = useStore((state) => state.resolutionPlaying);
  const finishResolution = useStore((state) => state.finishResolution);

  const board = snapshot?.board ?? null;
  const humanPower = snapshot?.human_power ?? null;
  const pending = snapshot?.pending;
  const pendingOrders = pending?.kind === "orders" ? pending : null;
  const possible = useMemo(
    () => pendingOrders?.possible_orders ?? {},
    [pendingOrders],
  );

  /* Map possible-order keys by base province for click resolution. */
  const keyByBase = useMemo(() => {
    const map = new Map<string, string>();
    for (const key of Object.keys(possible)) {
      map.set(baseProvince(key), key);
    }
    return map;
  }, [possible]);

  const provinceName = useCallback(
    (abbr: string) => mapMeta?.provinces[baseProvince(abbr)]?.name ?? abbr,
    [mapMeta],
  );

  /* ---------------------------------------------------------------- */
  /* SVG bootstrap                                                     */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/map.svg");
        const text = await response.text();
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = text;
        const svg = containerRef.current.querySelector("svg");
        if (!svg) return;
        svgRef.current = svg as SVGSVGElement;
        dressMap(svgRef.current);
        // Frame the continent: trim the empty arctic band of the stock chart.
        baseViewRef.current = { x: 12, y: 30, w: 1810, h: 1290 };
        viewRef.current = { ...baseViewRef.current };
        applyView();
        setSvgReady(true);
      } catch {
        // Map fetch failure is surfaced via the mapmeta toast already.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyView = useCallback(() => {
    const view = viewRef.current;
    svgRef.current?.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
  }, []);

  const zoomBy = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      const view = viewRef.current;
      const base = baseViewRef.current;
      const newW = Math.min(base.w * 1.15, Math.max(base.w / 7, view.w * factor));
      const scale = newW / view.w;
      const px = cx ?? view.x + view.w / 2;
      const py = cy ?? view.y + view.h / 2;
      view.x = px - (px - view.x) * scale;
      view.y = py - (py - view.y) * scale;
      view.w = newW;
      view.h = view.h * scale;
      applyView();
    },
    [applyView],
  );

  const resetView = useCallback(() => {
    viewRef.current = { ...baseViewRef.current };
    applyView();
  }, [applyView]);

  /* Convert a mouse event into SVG coordinates. */
  const svgPoint = useCallback((event: { clientX: number; clientY: number }) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const view = viewRef.current;
    return {
      x: view.x + ((event.clientX - rect.left) / rect.width) * view.w,
      y: view.y + ((event.clientY - rect.top) / rect.height) * view.h,
    };
  }, []);

  /* Wheel zoom + drag pan */
  useEffect(() => {
    const node = containerRef.current;
    if (!node || !svgReady) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = svgPoint(event);
      zoomBy(event.deltaY > 0 ? 1.12 : 1 / 1.12, point.x, point.y);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      // Pointer capture retargets pointerup to the container, so remember
      // what was actually under the cursor at press time.
      dragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        downTarget: event.target as Element,
      };
      node.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      setPanning(true);
      const rect = node.getBoundingClientRect();
      const view = viewRef.current;
      view.x -= (dx / rect.width) * view.w;
      view.y -= (dy / rect.height) * view.h;
      drag.startX = event.clientX;
      drag.startY = event.clientY;
      applyView();
    };
    const onPointerUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setPanning(false);
      if (drag && !drag.moved) {
        handleMapClick(drag.downTarget, event.clientX, event.clientY);
      }
    };

    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("pointerdown", onPointerDown);
    node.addEventListener("pointermove", onPointerMove);
    node.addEventListener("pointerup", onPointerUp);
    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("pointermove", onPointerMove);
      node.removeEventListener("pointerup", onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svgReady, svgPoint, zoomBy, applyView, possible, selectedLoc, viewPhase, humanPower]);

  /* ---------------------------------------------------------------- */
  /* Click logic                                                       */
  /* ---------------------------------------------------------------- */
  const openPopover = useCallback(
    (event: { clientX: number; clientY: number }, locKey: string, items: OrderChoice[], title: string) => {
      const stage = containerRef.current?.parentElement;
      const rect = stage?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.min(event.clientX - rect.left, rect.width - 250);
      const y = Math.min(event.clientY - rect.top, rect.height - Math.min(items.length * 44 + 40, 320));
      setPopover({ x: Math.max(8, x), y: Math.max(8, y), locKey, items, title });
    },
    [],
  );

  const handleMapClick = useCallback(
    (target: Element | null, clientX: number, clientY: number) => {
      setPopover(null);
      if (!pendingOrders || viewPhase) return;
      const event = { clientX, clientY };

      const clickedUnitLoc = unitLocFromElement(target);
      const clickedProvince = clickedUnitLoc
        ? baseProvince(clickedUnitLoc)
        : provinceFromElement(target);
      if (!clickedProvince) {
        setSelectedLoc(null);
        return;
      }

      const clickedKey = keyByBase.get(clickedProvince) ?? null;

      // A selected unit + a clicked target province → match legal orders.
      if (selectedLoc) {
        if (baseProvince(selectedLoc) === clickedProvince) {
          // Clicking the selected unit again shows its full order menu.
          openPopover(event, selectedLoc, choicesFor(possible, selectedLoc),
            `${provinceName(selectedLoc)} — orders`);
          return;
        }
        const candidates = ordersForClick(possible, selectedLoc, clickedProvince);
        if (candidates.length === 1) {
          setDraftOrder(selectedLoc, candidates[0].raw);
          setSelectedLoc(null);
          return;
        }
        if (candidates.length > 1) {
          openPopover(event, selectedLoc, candidates,
            `${provinceName(selectedLoc)} → ${provinceName(clickedProvince)}`);
          return;
        }
        // No candidate — fall through to possibly selecting another unit.
      }

      if (clickedKey) {
        const phaseType = pendingOrders.phase_type;
        if (phaseType === "M") {
          setSelectedLoc(clickedKey);
        } else {
          // Retreats and builds go straight to the menu.
          openPopover(event, clickedKey, choicesFor(possible, clickedKey),
            `${provinceName(clickedKey)} — choose`);
        }
        return;
      }

      setSelectedLoc(null);
    },
    [pendingOrders, viewPhase, keyByBase, selectedLoc, possible, provinceName, openPopover, setDraftOrder, setSelectedLoc],
  );

  /* ---------------------------------------------------------------- */
  /* Painting                                                          */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !svgReady || !mapMeta) return;

    // Decide which board to show.
    let units: UnitGlyph[] = [];
    let influence: Record<string, string[]> = {};
    let centers: Record<string, string[]> = {};
    let orders: DrawnOrder[] = [];
    let results: Record<string, string[]> = {};
    let animate = false;

    const historyEntry = viewPhase
      ? snapshot?.history.find((phase) => phase.phase === viewPhase)
      : null;

    if (historyEntry) {
      centers = historyEntry.centers;
      influence = historyEntry.centers;
      units = unpackUnits(historyEntry.units);
      orders = drawableOrders(historyEntry.orders, historyEntry.results);
      results = historyEntry.results;
    } else if (resolutionPlaying && resolution) {
      const played = snapshot?.history.find((phase) => phase.phase === resolution.phase);
      const boardUnits = played?.units ?? resolution.board_after.units;
      centers = played?.centers ?? resolution.board_after.centers;
      influence = centers;
      units = unpackUnits(boardUnits);
      orders = drawableOrders(resolution.orders, resolution.results);
      results = resolution.results;
      animate = true;
    } else if (board) {
      centers = board.centers;
      influence = board.influence && Object.keys(board.influence).length > 0 ? board.influence : board.centers;
      units = unpackUnits(board.units);
      if (humanPower && pendingOrders) {
        orders = Object.values(draftOrders).map((raw) => ({
          parsed: parseOrder(raw),
          power: humanPower,
        }));
      }
    }

    paintInfluence(svg, influence);
    paintSupplyCenters(svg, centers);

    const selectableBases = new Set<string>();
    if (pendingOrders && !viewPhase && !resolutionPlaying) {
      for (const key of Object.keys(possible)) selectableBases.add(baseProvince(key));
    }
    const selectableUnitLocs = new Set<string>();
    for (const base of selectableBases) selectableUnitLocs.add(base);
    for (const key of Object.keys(possible)) selectableUnitLocs.add(key.toUpperCase());

    paintUnits(svg, mapMeta, units, humanPower, selectableUnitLocs, selectedLoc);
    paintOrders(svg, mapMeta, orders, { animate });
    paintResultMarks(svg, mapMeta, results, animate);

    // Highlight legal click-targets for the selected unit.
    const targets = new Set<string>();
    if (selectedLoc && pendingOrders) {
      for (const choice of choicesFor(possible, selectedLoc)) {
        for (const target of clickTargets(choice.parsed)) targets.add(target);
      }
    }
    paintHighlights(svg, targets, selectedLoc);
  }, [
    svgReady,
    mapMeta,
    board,
    snapshot,
    draftOrders,
    selectedLoc,
    possible,
    pendingOrders,
    humanPower,
    viewPhase,
    resolution,
    resolutionPlaying,
  ]);

  /* Resolution playback timer */
  useEffect(() => {
    if (!resolutionPlaying) return;
    const timer = window.setTimeout(() => finishResolution(), 2600);
    return () => window.clearTimeout(timer);
  }, [resolutionPlaying, finishResolution]);

  const viewingDescription = viewPhase ? describePhase(viewPhase) : null;

  return (
    <>
      <div
        ref={containerRef}
        className={`mapwrap${panning ? " mapwrap--panning" : ""}`}
        role="application"
        aria-label="Diplomacy map"
      />
      {!svgReady && (
        <div className="veil" style={{ position: "absolute", inset: 0 }}>
          <span className="display">Unrolling the chart…</span>
        </div>
      )}

      <div className="stage__controls">
        <button className="btn" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom in">+</button>
        <button className="btn" onClick={() => zoomBy(1.25)} aria-label="Zoom out">−</button>
        <button className="btn" onClick={resetView} aria-label="Reset view" style={{ fontSize: 12 }}>⌂</button>
      </div>

      {viewingDescription && (
        <div className="viewing-banner">
          <span>
            Reviewing <b>{viewingDescription.full}</b>
          </span>
          <button className="btn btn--small" onClick={() => setViewPhase(null)}>
            Return to live board
          </button>
        </div>
      )}

      {resolutionPlaying && resolution && (
        <div className="viewing-banner" style={{ borderColor: "var(--brass-bright)" }}>
          <span className="display" style={{ fontSize: 12 }}>
            {describePhase(resolution.phase).title} — the adjudication
          </span>
        </div>
      )}

      {pendingOrders && !viewPhase && !resolutionPlaying && !selectedLoc && (
        <div className="stage__hint">
          {pendingOrders.phase_type === "M"
            ? "Click one of your glowing units, then a destination. Click it again for the full order menu."
            : pendingOrders.phase_type === "R"
              ? "Click a dislodged unit's province to choose its retreat."
              : "Click a highlighted home centre to place a build, or a unit to disband."}
        </div>
      )}

      {popover && (
        <div className="popover" style={{ left: popover.x, top: popover.y }}>
          <div className="popover__title">{popover.title}</div>
          {popover.items.map((item) => (
            <button
              key={item.raw}
              onClick={() => {
                setDraftOrder(popover.locKey, item.raw);
                setSelectedLoc(null);
                setPopover(null);
              }}
            >
              {describeChoice(item.parsed, provinceName)}
              <span className="mono">{item.raw}</span>
            </button>
          ))}
          <button onClick={() => setPopover(null)} style={{ color: "var(--ivory-faint)" }}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}

function unpackUnits(unitsByPower: Record<string, string[]>): UnitGlyph[] {
  const glyphs: UnitGlyph[] = [];
  for (const [power, units] of Object.entries(unitsByPower)) {
    for (const unit of units) {
      const dislodged = unit.startsWith("*");
      glyphs.push({ unit: dislodged ? unit.slice(1) : unit, power, dislodged });
    }
  }
  return glyphs;
}

function drawableOrders(
  orders: Record<string, string[]>,
  results: Record<string, string[]>,
): DrawnOrder[] {
  const drawn: DrawnOrder[] = [];
  for (const [power, powerOrders] of Object.entries(orders)) {
    for (const raw of powerOrders ?? []) {
      const parsed = parseOrder(raw);
      const unitKey = `${parsed.unitType ?? "A"} ${parsed.loc}`;
      const codes = results[unitKey] ?? results[`${parsed.unitType} ${parsed.loc}`] ?? [];
      const failed = codes.some((code) => code && code !== "");
      drawn.push({ parsed, power, failed });
    }
  }
  return drawn;
}
