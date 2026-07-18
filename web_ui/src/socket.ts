// WebSocket client with auto-reconnect. All sends go through here.

import { useStore } from "./store";
import type { NewGameConfig, ResumeConfig, ServerMessage } from "./types";

let socket: WebSocket | null = null;
let reconnectDelay = 500;
let closedByUs = false;

function wsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.host}/ws`;
}

export function connect(): void {
  closedByUs = false;
  const store = useStore.getState();

  socket = new WebSocket(wsUrl());

  socket.onopen = () => {
    reconnectDelay = 500;
    useStore.getState().setConnected(true);
  };

  socket.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data) as ServerMessage;
      useStore.getState().applyServerMessage(message);
    } catch {
      // Ignore malformed frames; the next snapshot restores consistency.
    }
  };

  socket.onclose = () => {
    useStore.getState().setConnected(false);
    socket = null;
    if (!closedByUs) {
      window.setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.7, 8000);
    }
  };

  socket.onerror = () => {
    socket?.close();
  };

  void store;
}

export function disconnect(): void {
  closedByUs = true;
  socket?.close();
}

function send(payload: Record<string, unknown>): boolean {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    useStore.getState().pushToast("error", "Not connected to the game service yet.");
    return false;
  }
  socket.send(JSON.stringify(payload));
  return true;
}

export function sendNewGame(config: NewGameConfig): boolean {
  return send({ type: "new_game", config });
}

export function sendResumeGame(config: ResumeConfig): boolean {
  return send({ type: "resume_game", config });
}

export function sendStopGame(): boolean {
  return send({ type: "stop_game" });
}

export function sendOrders(orders: string[]): boolean {
  return send({ type: "submit_orders", orders });
}

export function sendMessages(messages: { recipient: string; content: string }[]): boolean {
  return send({ type: "submit_messages", messages });
}

export async function fetchRuns(): Promise<void> {
  try {
    const response = await fetch("/api/runs");
    if (!response.ok) return;
    const data = await response.json();
    useStore.getState().setRuns(data.runs ?? []);
  } catch {
    // Landing screen simply shows no saved campaigns.
  }
}

export async function fetchMapMeta(): Promise<void> {
  try {
    const response = await fetch("/api/mapmeta");
    if (!response.ok) throw new Error(String(response.status));
    useStore.getState().setMapMeta(await response.json());
  } catch {
    useStore.getState().pushToast("error", "Could not load map data — is the game service running?");
  }
}
