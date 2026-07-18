import { create } from "zustand";
import type {
  ChatMessage,
  MapMeta,
  PhaseResult,
  SavedRun,
  ServerMessage,
  Snapshot,
} from "./types";
import { describePhase, powerTitle } from "./format";

export interface Toast {
  id: number;
  tone: "info" | "error" | "success";
  text: string;
}

export interface JournalEntry {
  id: number;
  phase: string;
  icon: "phase" | "orders" | "wire" | "seal" | "system";
  text: string;
  detail?: string;
}

export type DockTab = "orders" | "dispatches" | "journal";

interface UIState {
  connected: boolean;
  snapshot: Snapshot | null;
  mapMeta: MapMeta | null;
  runs: SavedRun[];

  dockTab: DockTab;
  unreadDispatches: number;

  // Order drafting
  draftOrders: Record<string, string>;
  draftPhase: string | null;
  ordersSubmitted: boolean;
  selectedLoc: string | null;

  // Message drafting
  outbox: { recipient: string; content: string }[];
  messagesSubmittedRound: string | null;

  // Live message feed (event-sourced; snapshot refreshes it wholesale)
  liveMessages: ChatMessage[];

  // History viewing / resolution playback
  viewPhase: string | null; // null = live board
  resolution: PhaseResult | null;
  resolutionPlaying: boolean;

  toasts: Toast[];
  journal: JournalEntry[];

  // actions
  setConnected(connected: boolean): void;
  setMapMeta(meta: MapMeta): void;
  setRuns(runs: SavedRun[]): void;
  applyServerMessage(message: ServerMessage): void;
  setDockTab(tab: DockTab): void;
  setDraftOrder(loc: string, order: string | null): void;
  clearDrafts(): void;
  markOrdersSubmitted(): void;
  setSelectedLoc(loc: string | null): void;
  addToOutbox(recipient: string, content: string): void;
  removeFromOutbox(index: number): void;
  clearOutbox(): void;
  markMessagesSubmitted(round: string): void;
  setViewPhase(phase: string | null): void;
  finishResolution(): void;
  pushToast(tone: Toast["tone"], text: string): void;
  dismissToast(id: number): void;
}

let nextId = 1;

export const useStore = create<UIState>((set, get) => ({
  connected: false,
  snapshot: null,
  mapMeta: null,
  runs: [],
  dockTab: "orders",
  unreadDispatches: 0,
  draftOrders: {},
  draftPhase: null,
  ordersSubmitted: false,
  selectedLoc: null,
  outbox: [],
  messagesSubmittedRound: null,
  liveMessages: [],
  viewPhase: null,
  resolution: null,
  resolutionPlaying: false,
  toasts: [],
  journal: [],

  setConnected: (connected) => set({ connected }),
  setMapMeta: (mapMeta) => set({ mapMeta }),
  setRuns: (runs) => set({ runs }),

  applyServerMessage: (message) => {
    if (message.type === "snapshot") {
      const snapshot = message.data;
      const state = get();
      const patch: Partial<UIState> = {
        snapshot,
        liveMessages: snapshot.messages ?? [],
      };

      const pending = snapshot.pending;
      // On first contact (page load / reconnect), open the tab the game is
      // actually waiting on.
      if (!state.snapshot && pending) {
        patch.dockTab = pending.kind === "messages" ? "dispatches" : "orders";
      }
      if (pending?.kind === "orders") {
        if (state.draftPhase !== pending.phase) {
          patch.draftOrders = {};
          patch.draftPhase = pending.phase;
          patch.ordersSubmitted = false;
          patch.selectedLoc = null;
        }
      } else if (snapshot.status === "idle" || snapshot.status === "finished") {
        patch.selectedLoc = null;
      }
      if (snapshot.status === "idle") {
        patch.viewPhase = null;
        patch.resolution = null;
        patch.resolutionPlaying = false;
        patch.journal = [];
        patch.draftOrders = {};
        patch.draftPhase = null;
        patch.ordersSubmitted = false;
        patch.outbox = [];
        patch.liveMessages = [];
        patch.unreadDispatches = 0;
        patch.messagesSubmittedRound = null;
      }
      set(patch);
      return;
    }

    if (message.type === "error") {
      get().pushToast("error", message.message);
      if (message.request_type === "submit_orders") {
        set({ ordersSubmitted: false });
      }
      return;
    }

    // Events
    const { kind, data } = message;
    const state = get();
    const journal = (icon: JournalEntry["icon"], text: string, detail?: string) => {
      const phase = (data.phase as string) ?? state.snapshot?.board?.phase ?? "";
      set((current) => ({
        journal: [
          { id: nextId++, phase, icon, text, detail },
          ...current.journal,
        ].slice(0, 400),
      }));
    };

    switch (kind) {
      case "session_started": {
        journal("system", data.is_resuming ? "Campaign resumed." : "A new campaign begins.");
        break;
      }
      case "phase_start": {
        const described = describePhase(data.phase as string);
        journal("phase", `${described.title} — ${described.kind || "new phase"}.`);
        set({ viewPhase: null });
        break;
      }
      case "awaiting_orders": {
        const phase = (data.phase as string) ?? "";
        if (state.draftPhase !== phase) {
          set({ draftOrders: {}, draftPhase: phase, ordersSubmitted: false, selectedLoc: null });
        }
        set({ dockTab: "orders" });
        journal("orders", "The adjudicator awaits your orders.");
        break;
      }
      case "awaiting_messages": {
        set({ messagesSubmittedRound: null, dockTab: "dispatches", unreadDispatches: 0 });
        const round = Number(data.round_index ?? 0) + 1;
        journal("wire", `The wire is open — negotiation round ${round}.`);
        break;
      }
      case "message_added": {
        const chat: ChatMessage = {
          sender: String(data.sender ?? ""),
          recipient: String(data.recipient ?? ""),
          message: String(data.message ?? ""),
          phase: String(data.phase ?? ""),
          time_sent: null,
          round_index: typeof data.round_index === "number" ? data.round_index : undefined,
        };
        set((current) => ({
          liveMessages: [...current.liveMessages, chat],
          unreadDispatches:
            current.dockTab === "dispatches" ? 0 : current.unreadDispatches + 1,
        }));
        break;
      }
      case "human_orders_set": {
        journal("orders", "Your orders are lodged with the adjudicator.");
        break;
      }
      case "phase_processed": {
        const result = data as unknown as PhaseResult;
        if (result && result.phase) {
          set({ resolution: result, resolutionPlaying: true, viewPhase: null });
          const described = describePhase(result.phase);
          journal("seal", `${described.title} adjudicated.`);
        }
        break;
      }
      case "game_over": {
        const winner = data.winner ? powerTitle(String(data.winner)) : null;
        journal(
          "seal",
          winner ? `${winner} claims Europe.` : "The campaign has ended.",
        );
        break;
      }
      case "session_error": {
        journal("system", `The session hit an error: ${String(data.error ?? "unknown")}`);
        break;
      }
      default:
        break;
    }
  },

  setDockTab: (dockTab) =>
    set((state) => ({
      dockTab,
      unreadDispatches: dockTab === "dispatches" ? 0 : state.unreadDispatches,
    })),

  setDraftOrder: (loc, order) =>
    set((state) => {
      const draftOrders = { ...state.draftOrders };
      if (order === null) delete draftOrders[loc];
      else draftOrders[loc] = order;
      return { draftOrders };
    }),
  clearDrafts: () => set({ draftOrders: {}, selectedLoc: null }),
  markOrdersSubmitted: () => set({ ordersSubmitted: true, selectedLoc: null }),
  setSelectedLoc: (selectedLoc) => set({ selectedLoc }),

  addToOutbox: (recipient, content) =>
    set((state) => ({ outbox: [...state.outbox, { recipient, content }] })),
  removeFromOutbox: (index) =>
    set((state) => ({ outbox: state.outbox.filter((_, i) => i !== index) })),
  clearOutbox: () => set({ outbox: [] }),
  markMessagesSubmitted: (round) =>
    set({ messagesSubmittedRound: round, outbox: [] }),

  setViewPhase: (viewPhase) => set({ viewPhase }),
  finishResolution: () => set({ resolutionPlaying: false }),

  pushToast: (tone, text) => {
    const id = nextId++;
    set((state) => ({ toasts: [...state.toasts, { id, tone, text }] }));
    window.setTimeout(() => get().dismissToast(id), tone === "error" ? 6500 : 3500);
  },
  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
