import type { AgentTelemetryEvent, OfficeSnapshot, Outcome, RoomId, UiStatus } from "./contract";
import { ROOM_IDS, ROOM_NAMES, outcomeOf, toUiStatus } from "./contract";

/** Estado da sala de operações que a UI desenha. Funções puras, sem React. */

export interface OfficeAgent {
  id: string;
  name: string;
  role: string;
  status: UiStatus;
  task: string;
  step: number;
  /** Desfecho do último ciclo (concluído, retry, dead letter), se houver. */
  outcome: Outcome | null;
}

export interface OfficeRoom {
  id: RoomId;
  name: string;
  agents: OfficeAgent[];
}

export interface LogEntry {
  id: string;
  at: string;
  room: RoomId | "system";
  agent: string;
  text: string;
  tone: UiStatus | Outcome | "system";
}

export interface OfficeState {
  rooms: OfficeRoom[];
  log: LogEntry[];
  events: number;
  tokens: number;
  costUsd: number;
  /** Último acumulado (tokens, custo) visto por agente, para somar só o incremento. */
  ledger: Record<string, { tokens: number; cost: number }>;
}

export const DEFAULT_MAX_LOG = 40;

/** "growth-sdr" → "Growth Sdr": nome legível para agentes que o snapshot não trouxe. */
function nameFromId(id: string) {
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(" ");
}

export function officeFromSnapshot(snapshot: OfficeSnapshot): OfficeState {
  // As 5 salas sempre aparecem, na ordem fixa, mesmo que o snapshot omita alguma.
  const rooms = ROOM_IDS.map((id) => {
    const src = snapshot.rooms.find((r) => r.id === id);
    return {
      id,
      name: src?.name ?? ROOM_NAMES[id],
      agents: (src?.agents ?? []).map((a) => ({
        id: a.agent_id,
        name: a.name,
        role: a.agent_role,
        status: toUiStatus(a.status),
        task: a.task_title,
        step: 0,
        outcome: outcomeOf(a.status),
      })),
    };
  });
  return { rooms, log: [], events: 0, tokens: 0, costUsd: 0, ledger: {} };
}

export function describeEvent(e: AgentTelemetryEvent): { text: string; tone: LogEntry["tone"] } {
  const task = e.task_title || "tarefa sem título";
  switch (e.status) {
    case "working":
      return { text: `${task} · passo ${e.step}`, tone: "working" };
    case "verifying":
      return { text: `verificando: ${task}`, tone: "verifying" };
    case "retrying":
      return { text: `nova tentativa (passo ${e.step}): ${task}`, tone: "retrying" };
    case "completed":
      return { text: `concluiu: ${task}`, tone: "completed" };
    case "dead_letter":
      return { text: `falhou e foi para dead letter: ${task}`, tone: "dead_letter" };
    case "idle":
      return { text: "aguardando tarefa", tone: "idle" };
  }
}

/**
 * Aplica um evento: atualiza o agente (criando-o se for novo), soma o custo e
 * empurra uma linha no topo do log, limitado a `maxLog` linhas.
 *
 * tokens_used e cost_usd são acumulados por tarefa no contrato; o total da sala soma
 * só o incremento desde o último evento daquele agente.
 */
export function applyEvent(state: OfficeState, e: AgentTelemetryEvent, maxLog = DEFAULT_MAX_LOG): OfficeState {
  const ui = toUiStatus(e.status);
  // O nome vem do snapshot; procura o agente em qualquer sala (ele pode ter trocado de sala).
  const known = state.rooms.flatMap((r) => r.agents).find((a) => a.id === e.agent_id);
  const agentName = known?.name ?? nameFromId(e.agent_id);

  const rooms = state.rooms.map((room) => {
    const idx = room.agents.findIndex((a) => a.id === e.agent_id);
    if (room.id !== e.room) {
      // Agente que trocou de sala: sai da antiga.
      return idx === -1 ? room : { ...room, agents: room.agents.filter((a) => a.id !== e.agent_id) };
    }
    const next: OfficeAgent = {
      id: e.agent_id,
      name: agentName,
      role: e.agent_role,
      status: ui,
      task: e.task_title,
      step: e.step,
      outcome: outcomeOf(e.status),
    };
    const agents = idx === -1 ? [...room.agents, next] : room.agents.map((a, i) => (i === idx ? next : a));
    return { ...room, agents };
  });

  // Incremento de tokens/custo: o contrato manda o acumulado da tarefa atual. Se o
  // acumulado cair, é uma tarefa nova e o valor inteiro conta.
  const before = state.ledger[e.agent_id];
  const sameTask = before !== undefined && e.tokens_used >= before.tokens;
  const dTokens = sameTask ? e.tokens_used - before.tokens : e.tokens_used;
  const dCost = sameTask ? Math.max(0, e.cost_usd - before.cost) : e.cost_usd;

  // `idle` só atualiza o estado: "aguardando tarefa" não é atividade e encheria o log
  // (o harness manda um evento por agente ao conectar).
  const { text, tone } = describeEvent(e);
  const log =
    e.status === "idle"
      ? state.log
      : [{ id: e.event_id, at: e.timestamp, room: e.room, agent: agentName, text, tone } satisfies LogEntry, ...state.log].slice(0, Math.max(1, maxLog));

  return {
    rooms,
    log,
    events: state.events + 1,
    tokens: state.tokens + dTokens,
    costUsd: state.costUsd + dCost,
    ledger: { ...state.ledger, [e.agent_id]: { tokens: e.tokens_used, cost: e.cost_usd } },
  };
}

export function pushSystemLog(state: OfficeState, text: string, at: string, maxLog = DEFAULT_MAX_LOG): OfficeState {
  const entry: LogEntry = { id: `sys-${at}-${state.log.length}`, at, room: "system", agent: "harness", text, tone: "system" };
  return { ...state, log: [entry, ...state.log].slice(0, Math.max(1, maxLog)) };
}
