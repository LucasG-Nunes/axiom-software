import type { RoomId } from "@/lib/telemetry/contract";
import type { OfficeRoom, OfficeAgent } from "@/lib/telemetry/office";

export const ROOM_COLOR: Record<RoomId, string> = {
  "core-engineering": "var(--color-mark-core)",
  "norte-financas": "var(--color-mark-norte)",
  "kinetix-fit": "var(--color-mark-kinetix)",
  "arremate-ai": "var(--color-mark-arremate)",
  "growth-ops": "var(--color-mark-growth)",
};

const STATUS_COLOR = {
  working: "var(--color-status-working)",
  verifying: "var(--color-status-verifying)",
  idle: "var(--color-status-idle)",
} as const;

const initials = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .slice(0, 2)
    .toUpperCase();

function Agent({ agent }: { agent: OfficeAgent }) {
  const color = STATUS_COLOR[agent.status];
  const task = agent.status === "idle" ? "aguardando tarefa" : agent.task;
  return (
    <li className="flex min-w-0 gap-3">
      <span
        aria-hidden
        className="relative flex h-8 w-8 shrink-0 items-center justify-center border font-mono text-[11px] text-zinc-200 transition-colors duration-[var(--duration-fast)]"
        style={{ borderColor: agent.status === "idle" ? "rgba(255,255,255,0.12)" : color }}
      >
        {initials(agent.name)}
        <span
          className="agent-dot absolute -right-[3px] -top-[3px] h-[7px] w-[7px] rounded-full transition-colors duration-[var(--duration-fast)]"
          data-status={agent.status}
          style={{ background: color, color }}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate text-sm text-white">
            {agent.name}
            {agent.role.toLowerCase() !== agent.name.toLowerCase() && (
              <span className="ml-2 font-mono text-[11px] text-zinc-500">{agent.role}</span>
            )}
          </p>
          <span className="shrink-0 font-mono text-[11px]" style={{ color }}>
            {agent.status}
          </span>
        </div>
        <span
          key={task}
          data-text={task}
          data-shimmer={agent.status === "working"}
          className={`t-think-text mt-0.5 truncate text-xs ${agent.status === "idle" ? "text-zinc-600" : "text-zinc-400"}`}
        >
          {task}
        </span>
      </div>
    </li>
  );
}

function SkeletonRow() {
  return (
    <div className="flex gap-3">
      <span className="h-8 w-8 shrink-0 bg-white/[0.06]" />
      <span className="flex-1 space-y-2 pt-1">
        <span className="block h-2 w-2/5 bg-white/[0.08]" />
        <span className="block h-2 w-4/5 bg-white/[0.05]" />
      </span>
    </div>
  );
}

export default function Room({ room, index, wide = false }: { room: OfficeRoom; index: number; wide?: boolean }) {
  const active = room.agents.filter((a) => a.status !== "idle").length;
  return (
    <article
      aria-label={room.name}
      style={{ ["--i" as string]: index }}
      className={`room-frame frame-ticks relative border bg-[#07080a]/80 p-4 md:p-5 ${wide ? "md:col-span-2" : ""}`}
    >
      {/* contorno em wireframe, desenhado na entrada */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <rect
          className="wire-rect"
          x="0"
          y="0"
          width="100%"
          height="100%"
          pathLength={1}
          fill="none"
          stroke="rgba(0,210,255,0.45)"
          strokeWidth="1"
          strokeDasharray="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <header className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-300">
          <span aria-hidden className="h-2 w-2" style={{ background: ROOM_COLOR[room.id] }} />
          {room.name}
        </h3>
        <span className="font-mono text-[11px] text-zinc-500">
          {active}/{room.agents.length} ativos
        </span>
      </header>

      <div className="t-skel mt-4">
        <div aria-hidden className="t-skel-skeleton space-y-4">
          <SkeletonRow />
          <SkeletonRow />
        </div>
        <ul className={`t-skel-content grid gap-4 ${wide ? "md:grid-cols-2 md:gap-x-8" : ""}`}>
          {room.agents.length === 0 && <li className="font-mono text-xs text-zinc-600">sala vazia</li>}
          {room.agents.map((a) => (
            <Agent key={a.id} agent={a} />
          ))}
        </ul>
      </div>
    </article>
  );
}
