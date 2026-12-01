import type { AgentStatus, AgentTelemetryEvent, OfficeSnapshot, RoomId } from "./contract";
import { ROOM_IDS, ROOM_NAMES } from "./contract";

/**
 * Stream simulado e determinístico: com a mesma seed, a mesma sequência de eventos
 * (ids, agentes, tarefas, status, tokens e intervalos) sai em toda carga da página.
 * Só a âncora de tempo (`origin`) muda, para o log mostrar horários atuais.
 */

export const DEFAULT_SEED = 0xa710c;
/** Âncora fixa usada quando nenhuma `origin` é passada (testes, snapshot do SSR). */
export const SIM_EPOCH = Date.UTC(2026, 0, 1, 12, 0, 0);

/** mulberry32: PRNG de 32 bits, pequeno e com boa distribuição. */
export function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = ReturnType<typeof createRng>;

const int = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
const pick = <T,>(rng: Rng, list: readonly T[]) => list[Math.floor(rng() * list.length)];

/** UUID v4 bem formado, mas tirado do PRNG (não de crypto) para ser reprodutível. */
export function seededUuid(rng: Rng): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(rng() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface SimAgent {
  agent_id: string;
  agent_role: string;
  name: string;
  room: RoomId;
}

export const SIM_AGENTS: readonly SimAgent[] = [
  { agent_id: "core-architect", agent_role: "architect", name: "Vega", room: "core-engineering" },
  { agent_id: "core-builder", agent_role: "builder", name: "Orion", room: "core-engineering" },
  { agent_id: "core-reviewer", agent_role: "reviewer", name: "Lyra", room: "core-engineering" },
  { agent_id: "norte-ledger", agent_role: "ledger", name: "Pólux", room: "norte-financas" },
  { agent_id: "norte-auditor", agent_role: "auditor", name: "Altair", room: "norte-financas" },
  { agent_id: "kinetix-coach", agent_role: "coach", name: "Rigel", room: "kinetix-fit" },
  { agent_id: "kinetix-analyst", agent_role: "analyst", name: "Deneb", room: "kinetix-fit" },
  { agent_id: "arremate-scout", agent_role: "scout", name: "Antares", room: "arremate-ai" },
  { agent_id: "arremate-appraiser", agent_role: "appraiser", name: "Mira", room: "arremate-ai" },
  { agent_id: "growth-sdr", agent_role: "sdr", name: "Sírius", room: "growth-ops" },
  { agent_id: "growth-analyst", agent_role: "analyst", name: "Capella", room: "growth-ops" },
];

export const SIM_TASKS: Record<RoomId, readonly string[]> = {
  "core-engineering": [
    "Refatorar a fila de jobs do harness",
    "Revisar PR de autenticação",
    "Migrar schema do Postgres",
    "Rodar a suíte de regressão",
    "Atualizar o pipeline de deploy",
  ],
  "norte-financas": [
    "Categorizar transações importadas",
    "Conciliar extrato bancário",
    "Gerar alerta de orçamento mensal",
    "Validar regras de metas",
  ],
  "kinetix-fit": [
    "Ajustar plano de treino semanal",
    "Calcular carga progressiva",
    "Sincronizar dados de treino",
    "Resumir feedback dos alunos",
  ],
  "arremate-ai": [
    "Ler edital de leilão",
    "Estimar lance máximo do lote",
    "Extrair dados da matrícula",
    "Monitorar novos editais",
  ],
  "growth-ops": [
    "Qualificar leads do WhatsApp",
    "Gerar variações de anúncio",
    "Atualizar painel de CAC",
    "Triar tickets de suporte",
  ],
};

/** Status inicial de cada agente no snapshot simulado (índice alinhado a SIM_AGENTS). */
const INITIAL_STATUS: readonly AgentStatus[] = [
  "working", "verifying", "idle",
  "working", "idle",
  "idle", "working",
  "verifying", "idle",
  "working", "idle",
];

const COST_PER_TOKEN_USD = 0.000006;

interface AgentRun {
  status: AgentStatus;
  task: string;
  step: number;
  tokens: number;
}

export interface SimTick {
  event: AgentTelemetryEvent;
  /** Espera antes deste evento, em ms. */
  delayMs: number;
}

function initialRuns(): AgentRun[] {
  return SIM_AGENTS.map((a, i) => {
    const status = INITIAL_STATUS[i];
    const busy = status !== "idle";
    return { status, task: busy ? SIM_TASKS[a.room][i % SIM_TASKS[a.room].length] : "", step: busy ? 2 : 0, tokens: busy ? 2400 : 0 };
  });
}

export function createSimulatedSnapshot(origin = SIM_EPOCH): OfficeSnapshot {
  const runs = initialRuns();
  const iso = new Date(origin).toISOString();
  return {
    generated_at: iso,
    rooms: ROOM_IDS.map((id) => ({
      id,
      name: ROOM_NAMES[id],
      agents: SIM_AGENTS.flatMap((a, i) =>
        a.room === id
          ? [{ agent_id: a.agent_id, agent_role: a.agent_role, name: a.name, status: runs[i].status, task_title: runs[i].task, updated_at: iso }]
          : [],
      ),
    })),
  };
}

/** Próximo status de um agente: a máquina de estados que o harness também segue. */
function advance(rng: Rng, run: AgentRun, room: RoomId): AgentRun {
  const grow = (steps: number) => run.tokens + steps * int(rng, 300, 2200);
  switch (run.status) {
    case "idle":
    case "completed":
    case "dead_letter":
      return { status: "working", task: pick(rng, SIM_TASKS[room]), step: 1, tokens: int(rng, 300, 1200) };
    case "working":
    case "retrying": {
      const r = rng();
      if (run.step >= 2 && r < 0.4) return { ...run, status: "verifying", tokens: grow(1) };
      return { ...run, status: "working", step: run.step + 1, tokens: grow(1) };
    }
    case "verifying": {
      const r = rng();
      if (r < 0.72) return { ...run, status: "completed" };
      if (r < 0.94) return { ...run, status: "retrying", step: run.step + 1, tokens: grow(1) };
      return { ...run, status: "dead_letter" };
    }
  }
}

/**
 * Gerador infinito e determinístico. `origin` (ms) só ancora os timestamps:
 * cada evento sai em `origin + soma dos delays`.
 */
export function* simulatedTelemetry(seed = DEFAULT_SEED, origin = SIM_EPOCH): Generator<SimTick, never, void> {
  const rng = createRng(seed);
  const runs = initialRuns();
  let clock = origin;
  let last = -1;
  for (;;) {
    // Nunca o mesmo agente duas vezes seguidas: o log fica mais legível.
    let i = Math.floor(rng() * SIM_AGENTS.length);
    if (i === last) i = (i + 1) % SIM_AGENTS.length;
    last = i;
    const agent = SIM_AGENTS[i];
    const run = advance(rng, runs[i], agent.room);
    runs[i] = run;
    const delayMs = int(rng, 900, 2400);
    clock += delayMs;
    yield {
      delayMs,
      event: {
        event_id: seededUuid(rng),
        agent_id: agent.agent_id,
        agent_role: agent.agent_role,
        room: agent.room,
        task_title: run.task,
        status: run.status,
        step: run.step,
        tokens_used: run.tokens,
        cost_usd: Math.round(run.tokens * COST_PER_TOKEN_USD * 10000) / 10000,
        timestamp: new Date(clock).toISOString(),
      },
    };
  }
}

/** Os `n` primeiros ticks (útil para testes e para preencher o log de entrada). */
export function takeSimulated(n: number, seed = DEFAULT_SEED, origin = SIM_EPOCH): SimTick[] {
  const gen = simulatedTelemetry(seed, origin);
  return Array.from({ length: n }, () => gen.next().value);
}
