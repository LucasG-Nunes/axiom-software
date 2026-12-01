import { describe, expect, it } from "vitest";
import { ROOM_IDS, parseOfficeSnapshot, parseTelemetryEvent } from "../contract";
import { applyEvent, officeFromSnapshot } from "../office";
import { backoffDelay } from "../backoff";
import {
  DEFAULT_SEED,
  SIM_AGENTS,
  SIM_EPOCH,
  createRng,
  createSimulatedSnapshot,
  simulatedTelemetry,
  takeSimulated,
} from "../simulated";

describe("stream simulado determinístico", () => {
  it("a mesma seed gera exatamente a mesma sequência", () => {
    expect(takeSimulated(300)).toEqual(takeSimulated(300));
    expect(takeSimulated(50, 7)).toEqual(takeSimulated(50, 7));
  });

  it("seeds diferentes geram sequências diferentes", () => {
    const a = takeSimulated(30, 1).map((t) => t.event.event_id);
    const b = takeSimulated(30, 2).map((t) => t.event.event_id);
    expect(a).not.toEqual(b);
  });

  it("fixa os primeiros eventos da seed padrão (regressão)", () => {
    // Se este teste quebrar, a sequência exibida na landing mudou.
    const first = takeSimulated(3).map(({ delayMs, event }) => ({
      delayMs,
      agent_id: event.agent_id,
      status: event.status,
      step: event.step,
      event_id: event.event_id,
    }));
    expect(first).toMatchSnapshot();
  });

  it("a origem só desloca os timestamps; o resto fica igual", () => {
    const origin = Date.UTC(2026, 10, 29, 18, 0, 0);
    const a = takeSimulated(40);
    const b = takeSimulated(40, DEFAULT_SEED, origin);
    a.forEach((tick, i) => {
      const { timestamp: ta, ...restA } = tick.event;
      const { timestamp: tb, ...restB } = b[i].event;
      expect(restA).toEqual(restB);
      expect(Date.parse(tb) - Date.parse(ta)).toBe(origin - SIM_EPOCH);
    });
  });

  it("todo evento gerado respeita o contrato", () => {
    for (const { event } of takeSimulated(500)) {
      expect(parseTelemetryEvent(JSON.stringify(event))).toEqual(event);
    }
  });

  it("event_id é único e os timestamps só avançam", () => {
    const ticks = takeSimulated(500);
    expect(new Set(ticks.map((t) => t.event.event_id)).size).toBe(ticks.length);
    for (let i = 1; i < ticks.length; i++) {
      const dt = Date.parse(ticks[i].event.timestamp) - Date.parse(ticks[i - 1].event.timestamp);
      expect(dt).toBe(ticks[i].delayMs);
    }
  });

  it("intervalos ficam entre 900 e 2400 ms", () => {
    for (const { delayMs } of takeSimulated(300)) {
      expect(delayMs).toBeGreaterThanOrEqual(900);
      expect(delayMs).toBeLessThanOrEqual(2400);
    }
  });

  it("cobre todas as salas e todos os status do contrato", () => {
    const ticks = takeSimulated(600);
    expect(new Set(ticks.map((t) => t.event.room))).toEqual(new Set(ROOM_IDS));
    const statuses = new Set(ticks.map((t) => t.event.status));
    for (const s of ["working", "verifying", "retrying", "completed", "dead_letter"]) expect(statuses).toContain(s);
  });

  it("o mesmo agente nunca emite dois eventos seguidos", () => {
    const ticks = takeSimulated(300);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i].event.agent_id).not.toBe(ticks[i - 1].event.agent_id);
  });

  it("o gerador continua a mesma sequência de onde parou", () => {
    const gen = simulatedTelemetry();
    const firstHalf = Array.from({ length: 20 }, () => gen.next().value);
    const secondHalf = Array.from({ length: 20 }, () => gen.next().value);
    expect([...firstHalf, ...secondHalf]).toEqual(takeSimulated(40));
  });

  it("o PRNG é reprodutível e fica em [0, 1)", () => {
    const a = createRng(123);
    const b = createRng(123);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe("snapshot simulado", () => {
  it("é válido no contrato e traz as 5 salas com todos os agentes", () => {
    const snap = createSimulatedSnapshot();
    expect(parseOfficeSnapshot(snap)).toEqual(snap);
    expect(snap.rooms.map((r) => r.id)).toEqual([...ROOM_IDS]);
    expect(snap.rooms.flatMap((r) => r.agents)).toHaveLength(SIM_AGENTS.length);
    expect(createSimulatedSnapshot()).toEqual(snap);
  });
});

describe("estado da sala (reducer)", () => {
  it("aplica eventos, mapeia status e limita o log", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const ticks = takeSimulated(120);
    for (const { event } of ticks) state = applyEvent(state, event, 25);
    expect(state.log).toHaveLength(25);
    expect(state.log[0].id).toBe(ticks.at(-1)!.event.event_id);
    expect(state.events).toBe(120);
    const statuses = new Set(state.rooms.flatMap((r) => r.agents.map((a) => a.status)));
    for (const s of statuses) expect(["working", "verifying", "idle"]).toContain(s);
  });

  it("completed e dead_letter deixam o agente idle e registram o desfecho no log", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const base = takeSimulated(1)[0].event;
    state = applyEvent(state, { ...base, status: "dead_letter" });
    const agent = state.rooms.flatMap((r) => r.agents).find((a) => a.id === base.agent_id)!;
    expect(agent.status).toBe("idle");
    expect(agent.outcome).toBe("dead_letter");
    expect(state.log[0].tone).toBe("dead_letter");
    expect(state.log[0].text).toContain("dead letter");
  });

  it("soma só o incremento de tokens de cada tarefa", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const e = takeSimulated(1)[0].event;
    state = applyEvent(state, { ...e, tokens_used: 1000, cost_usd: 0.006 });
    state = applyEvent(state, { ...e, event_id: "2b6f2a7c-5e1d-4c3a-9f2b-1a2b3c4d5e6f", tokens_used: 1500, cost_usd: 0.009 });
    expect(state.tokens).toBe(1500);
    expect(state.costUsd).toBeCloseTo(0.009, 6);
    // tarefa nova: o acumulado recomeça e conta inteiro
    state = applyEvent(state, { ...e, event_id: "3b6f2a7c-5e1d-4c3a-9f2b-1a2b3c4d5e6f", tokens_used: 200, cost_usd: 0.0012 });
    expect(state.tokens).toBe(1700);
  });

  it("agente que troca de sala mantém o nome e sai da sala antiga", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const e = { ...takeSimulated(1)[0].event, agent_id: "kinetix-coach", room: "arremate-ai" as const, status: "working" as const };
    state = applyEvent(state, e);
    expect(state.rooms.find((r) => r.id === "kinetix-fit")!.agents.some((a) => a.id === "kinetix-coach")).toBe(false);
    expect(state.rooms.find((r) => r.id === "arremate-ai")!.agents.at(-1)).toMatchObject({ id: "kinetix-coach", name: "Rigel" });
    expect(state.log[0].agent).toBe("Rigel");
  });

  it("evento idle atualiza o agente mas não vira linha no log", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const e = { ...takeSimulated(1)[0].event, agent_id: "core-architect", room: "core-engineering" as const, status: "idle" as const };
    state = applyEvent(state, e);
    expect(state.log).toHaveLength(0);
    expect(state.events).toBe(1);
    expect(state.rooms[0].agents.find((a) => a.id === "core-architect")!.status).toBe("idle");
  });

  it("agente desconhecido entra na sala do evento", () => {
    let state = officeFromSnapshot(createSimulatedSnapshot());
    const e = { ...takeSimulated(1)[0].event, agent_id: "growth-new-hire", room: "growth-ops" as const };
    state = applyEvent(state, e);
    const growth = state.rooms.find((r) => r.id === "growth-ops")!;
    expect(growth.agents.at(-1)).toMatchObject({ id: "growth-new-hire", name: "Growth New Hire" });
  });
});

describe("backoff", () => {
  it("dobra a cada tentativa e para no teto", () => {
    const noJitter = () => 0.5;
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => backoffDelay(n, {}, noJitter))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it("jitter fica dentro de ±20% e nunca passa do teto", () => {
    expect(backoffDelay(2, {}, () => 0)).toBe(3200);
    expect(backoffDelay(2, {}, () => 0.999999)).toBe(4800);
    expect(backoffDelay(10, {}, () => 0.999999)).toBe(30000);
  });
});
