import { describe, expect, it } from "vitest";
import {
  outcomeOf,
  parseOfficeSnapshot,
  parseTelemetryEvent,
  resolveEndpoints,
  toUiStatus,
  type AgentTelemetryEvent,
} from "../contract";

const valid: AgentTelemetryEvent = {
  event_id: "0b6f2a7c-5e1d-4c3a-9f2b-1a2b3c4d5e6f",
  agent_id: "core-builder",
  agent_role: "builder",
  room: "core-engineering",
  task_title: "Migrar schema do Postgres",
  status: "working",
  step: 3,
  tokens_used: 4210,
  cost_usd: 0.0253,
  timestamp: "2026-11-29T18:04:12.512Z",
};

describe("parseTelemetryEvent", () => {
  it("aceita o objeto do contrato", () => {
    expect(parseTelemetryEvent(valid)).toEqual(valid);
  });

  it("aceita a string JSON do `data` do SSE / mensagem do WebSocket", () => {
    expect(parseTelemetryEvent(JSON.stringify(valid))).toEqual(valid);
  });

  it("aceita timestamp sem frações de segundo", () => {
    expect(parseTelemetryEvent({ ...valid, timestamp: "2026-11-29T18:04:12Z" })).not.toBeNull();
  });

  it("aceita todos os status do contrato", () => {
    for (const status of ["idle", "working", "verifying", "retrying", "completed", "dead_letter"]) {
      expect(parseTelemetryEvent({ ...valid, status })?.status).toBe(status);
    }
  });

  it("descarta JSON quebrado e tipos que não são objeto", () => {
    expect(parseTelemetryEvent("{not json")).toBeNull();
    expect(parseTelemetryEvent("")).toBeNull();
    expect(parseTelemetryEvent(null)).toBeNull();
    expect(parseTelemetryEvent(42)).toBeNull();
    expect(parseTelemetryEvent([valid])).toBeNull();
  });

  it.each([
    ["event_id que não é uuid", { event_id: "evt-1" }],
    ["room fora da lista", { room: "marketing" }],
    ["status desconhecido", { status: "sleeping" }],
    ["step negativo", { step: -1 }],
    ["step fracionado", { step: 1.5 }],
    ["tokens como string", { tokens_used: "4210" }],
    ["custo negativo", { cost_usd: -0.01 }],
    ["timestamp com offset em vez de UTC", { timestamp: "2026-11-29T15:04:12-03:00" }],
    ["timestamp que não é ISO", { timestamp: "29/11/2026 18:04" }],
    ["agent_id vazio", { agent_id: "" }],
  ])("descarta %s", (_label, patch) => {
    expect(parseTelemetryEvent({ ...valid, ...patch })).toBeNull();
  });

  it("descarta evento sem campo obrigatório", () => {
    const rest: Partial<AgentTelemetryEvent> = { ...valid };
    delete rest.tokens_used;
    expect(parseTelemetryEvent(rest)).toBeNull();
  });

  it("ignora campos extras sem rejeitar o evento", () => {
    const parsed = parseTelemetryEvent({ ...valid, trace_id: "abc" });
    expect(parsed).toEqual(valid);
  });
});

describe("mapeamento de status para a UI", () => {
  it("retrying vira working; completed e dead_letter viram idle", () => {
    expect(toUiStatus("working")).toBe("working");
    expect(toUiStatus("retrying")).toBe("working");
    expect(toUiStatus("verifying")).toBe("verifying");
    expect(toUiStatus("idle")).toBe("idle");
    expect(toUiStatus("completed")).toBe("idle");
    expect(toUiStatus("dead_letter")).toBe("idle");
  });

  it("registra o desfecho só para retrying, completed e dead_letter", () => {
    expect(outcomeOf("retrying")).toBe("retrying");
    expect(outcomeOf("completed")).toBe("completed");
    expect(outcomeOf("dead_letter")).toBe("dead_letter");
    expect(outcomeOf("working")).toBeNull();
    expect(outcomeOf("idle")).toBeNull();
  });
});

describe("parseOfficeSnapshot", () => {
  const snapshot = {
    generated_at: "2026-11-29T18:00:00Z",
    rooms: [
      {
        id: "norte-financas",
        name: "Norte Finanças",
        agents: [
          {
            agent_id: "norte-ledger",
            agent_role: "ledger",
            name: "Pólux",
            status: "verifying",
            task_title: "Conciliar extrato bancário",
            updated_at: "2026-11-29T17:59:58Z",
          },
        ],
      },
    ],
  };

  it("aceita o snapshot do contrato", () => {
    expect(parseOfficeSnapshot(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("recusa sala desconhecida e agente sem nome", () => {
    expect(parseOfficeSnapshot({ ...snapshot, rooms: [{ ...snapshot.rooms[0], id: "lab" }] })).toBeNull();
    const agent = { ...snapshot.rooms[0].agents[0], name: "" };
    expect(parseOfficeSnapshot({ ...snapshot, rooms: [{ ...snapshot.rooms[0], agents: [agent] }] })).toBeNull();
  });
});

describe("resolveEndpoints", () => {
  it("SSE http → snapshot no mesmo host", () => {
    expect(resolveEndpoints("http://localhost:8000/api/v1/telemetry/stream")).toEqual({
      transport: "sse",
      streamUrl: "http://localhost:8000/api/v1/telemetry/stream",
      snapshotUrl: "http://localhost:8000/api/v1/office/snapshot",
    });
  });

  it("WebSocket ws/wss → snapshot em http/https", () => {
    expect(resolveEndpoints("ws://localhost:8000/ws/telemetry")).toMatchObject({
      transport: "ws",
      snapshotUrl: "http://localhost:8000/api/v1/office/snapshot",
    });
    expect(resolveEndpoints("wss://ops.useaxiom.cloud/ws/telemetry")?.snapshotUrl).toBe(
      "https://ops.useaxiom.cloud/api/v1/office/snapshot",
    );
  });

  it("recusa URL inválida ou protocolo sem suporte", () => {
    expect(resolveEndpoints("")).toBeNull();
    expect(resolveEndpoints("localhost:8000")).toBeNull();
    expect(resolveEndpoints("ftp://localhost/stream")).toBeNull();
  });
});
