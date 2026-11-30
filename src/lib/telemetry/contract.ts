import { z } from "zod";

/**
 * Contrato de telemetria com o axiom-agent-harness.
 *
 * - SSE:       GET  {origin}/api/v1/telemetry/stream  → `event: telemetry`, JSON no `data`
 * - WebSocket: ws://{host}/ws/telemetry               → o mesmo JSON por mensagem
 * - Snapshot:  GET  {origin}/api/v1/office/snapshot
 *
 * Qualquer mudança aqui precisa ser espelhada no harness (Pydantic).
 */

export const ROOM_IDS = [
  "core-engineering",
  "norte-financas",
  "kinetix-fit",
  "arremate-ai",
  "growth-ops",
] as const;

export const ROOM_NAMES: Record<RoomId, string> = {
  "core-engineering": "Core Engineering",
  "norte-financas": "Norte Finanças",
  "kinetix-fit": "Kinetix Fit",
  "arremate-ai": "Arremate AI",
  "growth-ops": "Growth Ops",
};

export const AGENT_STATUSES = [
  "idle",
  "working",
  "verifying",
  "retrying",
  "completed",
  "dead_letter",
] as const;

export const RoomIdSchema = z.enum(ROOM_IDS);
export const AgentStatusSchema = z.enum(AGENT_STATUSES);

export const AgentTelemetryEventSchema = z.object({
  event_id: z.uuid(),
  agent_id: z.string().min(1),
  agent_role: z.string().min(1),
  room: RoomIdSchema,
  task_title: z.string(),
  status: AgentStatusSchema,
  step: z.number().int().nonnegative(),
  tokens_used: z.number().int().nonnegative(),
  cost_usd: z.number().nonnegative().finite(),
  // ISO-8601 em UTC ("Z"); offsets como -03:00 são recusados.
  timestamp: z.iso.datetime(),
});

export const SnapshotAgentSchema = z.object({
  agent_id: z.string().min(1),
  agent_role: z.string().min(1),
  name: z.string().min(1),
  status: AgentStatusSchema,
  task_title: z.string(),
  updated_at: z.iso.datetime(),
});

export const OfficeSnapshotSchema = z.object({
  generated_at: z.iso.datetime(),
  rooms: z.array(
    z.object({
      id: RoomIdSchema,
      name: z.string().min(1),
      agents: z.array(SnapshotAgentSchema),
    }),
  ),
});

export type RoomId = z.infer<typeof RoomIdSchema>;
export type AgentStatus = z.infer<typeof AgentStatusSchema>;
export type AgentTelemetryEvent = z.infer<typeof AgentTelemetryEventSchema>;
export type SnapshotAgent = z.infer<typeof SnapshotAgentSchema>;
export type OfficeSnapshot = z.infer<typeof OfficeSnapshotSchema>;

/** Os três estados que a UI desenha. */
export type UiStatus = "working" | "verifying" | "idle";
/** Desfechos que não têm estado próprio na UI e ficam registrados no log. */
export type Outcome = "retrying" | "completed" | "dead_letter";

/** retrying → working; completed/dead_letter → idle. */
export function toUiStatus(status: AgentStatus): UiStatus {
  switch (status) {
    case "working":
    case "retrying":
      return "working";
    case "verifying":
      return "verifying";
    default:
      return "idle";
  }
}

export function outcomeOf(status: AgentStatus): Outcome | null {
  return status === "retrying" || status === "completed" || status === "dead_letter" ? status : null;
}

/** Aceita a string crua (SSE `data`, mensagem WS) ou um objeto já decodificado. */
function decode(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Evento válido ou `null` (JSON quebrado, campo faltando, room desconhecida...). */
export function parseTelemetryEvent(raw: unknown): AgentTelemetryEvent | null {
  const result = AgentTelemetryEventSchema.safeParse(decode(raw));
  return result.success ? result.data : null;
}

export function parseOfficeSnapshot(raw: unknown): OfficeSnapshot | null {
  const result = OfficeSnapshotSchema.safeParse(decode(raw));
  return result.success ? result.data : null;
}

export type TelemetryTransport = "sse" | "ws";

/**
 * Resolve a URL configurada em transporte + endpoint do snapshot.
 * `ws(s)://host/ws/telemetry` e `http(s)://host/api/v1/telemetry/stream` apontam para
 * `http(s)://host/api/v1/office/snapshot`.
 */
export function resolveEndpoints(url: string): { transport: TelemetryTransport; streamUrl: string; snapshotUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const { protocol } = parsed;
  let transport: TelemetryTransport;
  let httpProtocol: string;
  if (protocol === "ws:" || protocol === "wss:") {
    transport = "ws";
    httpProtocol = protocol === "wss:" ? "https:" : "http:";
  } else if (protocol === "http:" || protocol === "https:") {
    transport = "sse";
    httpProtocol = protocol;
  } else {
    return null;
  }
  return {
    transport,
    streamUrl: parsed.toString(),
    snapshotUrl: `${httpProtocol}//${parsed.host}/api/v1/office/snapshot`,
  };
}
