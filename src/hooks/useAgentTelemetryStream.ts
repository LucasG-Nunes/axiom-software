"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ROOM_IDS,
  ROOM_NAMES,
  parseOfficeSnapshot,
  parseTelemetryEvent,
  resolveEndpoints,
  type AgentTelemetryEvent,
  type OfficeSnapshot,
} from "@/lib/telemetry/contract";
import { backoffDelay } from "@/lib/telemetry/backoff";
import { DEFAULT_MAX_LOG, applyEvent, officeFromSnapshot, pushSystemLog, type OfficeState } from "@/lib/telemetry/office";
import { DEFAULT_SEED, createSimulatedSnapshot, simulatedTelemetry, type SimTick } from "@/lib/telemetry/simulated";

/**
 * Telemetria dos agentes para a seção Axiom Live Ops.
 *
 * - URL `ws://` / `wss://` → WebSocket; `http://` / `https://` → SSE (`event: telemetry`).
 *   Sem argumento, usa `NEXT_PUBLIC_AGENT_TELEMETRY_URL` (inlined no build).
 * - Sem URL, offline ou enquanto a conexão não abre: stream simulado determinístico
 *   (mesma seed → mesma sequência a cada carga). Ao conectar, troca para o snapshot real.
 * - Reconexão com backoff exponencial (1s → 30s, jitter) e log limitado a `maxLog` linhas.
 * - `paused` congela só a simulação (ex.: seção fora da tela); a conexão real continua.
 */

export type TelemetryMode = "simulated" | "live";
/** `disabled`: nenhuma URL configurada (só simulação). */
export type ConnectionState = "disabled" | "connecting" | "open" | "reconnecting" | "offline";

export interface UseAgentTelemetryOptions {
  paused?: boolean;
  maxLog?: number;
  seed?: number;
  /** Eventos simulados aplicados de uma vez na partida, para o log não nascer vazio. */
  prime?: number;
}

export interface AgentTelemetryStream extends OfficeState {
  mode: TelemetryMode;
  connection: ConnectionState;
  /** Eventos recebidos do harness e descartados por não respeitarem o contrato. */
  dropped: number;
  seed: number;
}

type Action =
  | { type: "reset"; snapshot: OfficeSnapshot }
  | { type: "events"; events: AgentTelemetryEvent[]; maxLog: number }
  | { type: "system"; text: string; maxLog: number };

function reducer(state: OfficeState, action: Action): OfficeState {
  switch (action.type) {
    case "reset":
      return { ...officeFromSnapshot(action.snapshot), log: state.log };
    case "events":
      return action.events.reduce((s, e) => applyEvent(s, e, action.maxLog), state);
    case "system":
      return pushSystemLog(state, action.text, new Date().toISOString(), action.maxLog);
  }
}

const EMPTY_SNAPSHOT = (): OfficeSnapshot => ({
  generated_at: new Date().toISOString(),
  rooms: ROOM_IDS.map((id) => ({ id, name: ROOM_NAMES[id], agents: [] })),
});

/** Re-ancora o evento simulado no relógio real (o conteúdo segue determinístico). */
const stamp = (e: AgentTelemetryEvent, at: number): AgentTelemetryEvent => ({ ...e, timestamp: new Date(at).toISOString() });

function useDocumentHidden() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const sync = () => setHidden(document.visibilityState === "hidden");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  return hidden;
}

export function useAgentTelemetryStream(wsOrSseUrl?: string, options: UseAgentTelemetryOptions = {}): AgentTelemetryStream {
  const { paused = false, maxLog = DEFAULT_MAX_LOG, seed = DEFAULT_SEED, prime = 6 } = options;
  // Referência direta: o Next só faz o inline de `process.env.NEXT_PUBLIC_*` escrito assim.
  const url = (wsOrSseUrl ?? process.env.NEXT_PUBLIC_AGENT_TELEMETRY_URL ?? "").trim();
  const endpoints = useMemo(() => (url ? resolveEndpoints(url) : null), [url]);

  const [state, dispatch] = useReducer(reducer, undefined, () => officeFromSnapshot(createSimulatedSnapshot()));
  const [socketState, setConnection] = useState<Exclude<ConnectionState, "disabled">>("connecting");
  const connection: ConnectionState = endpoints ? socketState : "disabled";
  const [dropped, setDropped] = useState(0);
  const hidden = useDocumentHidden();

  const maxLogRef = useRef(maxLog);
  useEffect(() => {
    maxLogRef.current = maxLog;
  }, [maxLog]);

  // ---- Simulação -----------------------------------------------------------------
  const sim = useRef<{ gen: Generator<SimTick, never, void>; pending: SimTick | null; primed: boolean; seed: number } | null>(null);
  const simActive = connection !== "open" && !paused && !hidden;

  useEffect(() => {
    if (!simActive) return;
    if (!sim.current || sim.current.seed !== seed) {
      sim.current = { gen: simulatedTelemetry(seed), pending: null, primed: false, seed };
    }
    const s = sim.current;
    if (!s.primed && prime > 0) {
      s.primed = true;
      const ticks = Array.from({ length: prime }, () => s.gen.next().value);
      let at = Date.now() - ticks.reduce((sum, t) => sum + t.delayMs, 0);
      const events = ticks.map((t) => stamp(t.event, (at += t.delayMs)));
      dispatch({ type: "events", events, maxLog: maxLogRef.current });
    }
    let timer = 0;
    const schedule = () => {
      const tick = s.pending ?? s.gen.next().value;
      s.pending = tick;
      timer = window.setTimeout(() => {
        s.pending = null;
        dispatch({ type: "events", events: [stamp(tick.event, Date.now())], maxLog: maxLogRef.current });
        schedule();
      }, tick.delayMs);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [simActive, seed, prime]);

  // ---- Conexão real ------------------------------------------------------------
  useEffect(() => {
    if (!endpoints) return;
    let disposed = false;
    let attempt = 0;
    let retryTimer = 0;
    let wasOpen = false;
    let ready = false;
    let buffer: AgentTelemetryEvent[] = [];
    let source: EventSource | WebSocket | null = null;
    let snapshotAbort: AbortController | null = null;

    const close = () => {
      snapshotAbort?.abort();
      snapshotAbort = null;
      if (source) {
        if (source instanceof WebSocket) {
          source.onopen = source.onmessage = source.onclose = source.onerror = null;
        } else {
          source.onopen = source.onmessage = source.onerror = null;
        }
        source.close();
        source = null;
      }
    };

    const onPayload = (data: unknown) => {
      const event = parseTelemetryEvent(data);
      if (!event) {
        setDropped((n) => n + 1);
        return;
      }
      if (ready) dispatch({ type: "events", events: [event], maxLog: maxLogRef.current });
      else buffer.push(event);
    };

    const onOpen = () => {
      if (disposed) return;
      attempt = 0;
      wasOpen = true;
      setConnection("open");
      snapshotAbort = new AbortController();
      fetch(endpoints.snapshotUrl, { signal: snapshotAbort.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((json) => {
          if (disposed || !source) return;
          const snapshot = json ? parseOfficeSnapshot(json) : null;
          dispatch({ type: "reset", snapshot: snapshot ?? EMPTY_SNAPSHOT() });
          dispatch({
            type: "system",
            text: snapshot ? "conectado ao harness · snapshot carregado" : "conectado ao harness · snapshot indisponível",
            maxLog: maxLogRef.current,
          });
          ready = true;
          const pending = buffer;
          buffer = [];
          if (pending.length) dispatch({ type: "events", events: pending, maxLog: maxLogRef.current });
        });
    };

    const fail = () => {
      if (disposed) return;
      close();
      ready = false;
      buffer = [];
      if (wasOpen) {
        wasOpen = false;
        dispatch({ type: "reset", snapshot: createSimulatedSnapshot() });
        dispatch({ type: "system", text: "conexão perdida · modo simulado até reconectar", maxLog: maxLogRef.current });
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setConnection("offline");
        return; // o evento `online` reconecta
      }
      setConnection("reconnecting");
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => connect(true), backoffDelay(attempt++));
    };

    function connect(retry: boolean) {
      if (disposed) return;
      close();
      // A primeira tentativa herda o "connecting" inicial (sem setState síncrono no efeito).
      if (retry) setConnection("reconnecting");
      try {
        if (endpoints!.transport === "ws") {
          const ws = new WebSocket(endpoints!.streamUrl);
          ws.onopen = onOpen;
          ws.onmessage = (m) => onPayload(m.data);
          ws.onclose = fail;
          source = ws;
        } else {
          const es = new EventSource(endpoints!.streamUrl);
          // Só `event: telemetry`; `event: alert` (aditivo do harness) fica de fora.
          es.addEventListener("telemetry", (m) => onPayload((m as MessageEvent).data));
          es.onopen = onOpen;
          // O EventSource tenta de novo sozinho, sem backoff: fechamos e reagendamos.
          es.onerror = fail;
          source = es;
        }
      } catch {
        fail();
      }
    }

    const onOffline = () => fail();
    const onOnline = () => {
      attempt = 0;
      window.clearTimeout(retryTimer);
      connect(true);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    // Offline na partida: a tentativa falha na hora e `fail` marca "offline".
    connect(false);

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      close();
    };
  }, [endpoints]);

  return {
    ...state,
    mode: connection === "open" ? "live" : "simulated",
    connection,
    dropped,
    seed,
  };
}
