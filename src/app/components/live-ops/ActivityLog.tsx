import type { LogEntry } from "@/lib/telemetry/office";
import { ROOM_COLOR } from "./Room";

const TONE: Record<LogEntry["tone"], { mark: string; color: string }> = {
  working: { mark: "›", color: "var(--color-status-working)" },
  verifying: { mark: "?", color: "var(--color-status-verifying)" },
  idle: { mark: "·", color: "var(--color-status-idle)" },
  retrying: { mark: "↻", color: "var(--color-status-verifying)" },
  completed: { mark: "✓", color: "#34d399" },
  dead_letter: { mark: "✕", color: "#f87171" },
  system: { mark: "#", color: "#e4e4e7" },
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour12: false });

/** Streaming text (transitions.dev #30): só a linha mais nova resolve palavra a palavra. */
function Streamed({ text }: { text: string }) {
  return text.split(" ").map((w, i) => (
    <span key={i} className="t-stream-w" style={{ ["--w" as string]: i }}>
      {w}
      {" "}
    </span>
  ));
}

export default function ActivityLog({ entries, limit = 14 }: { entries: LogEntry[]; limit?: number }) {
  const shown = entries.slice(0, limit);
  return (
    <ol
      role="log"
      aria-live="off"
      aria-label="Log de atividades dos agentes"
      className="space-y-2.5 font-mono text-[12px] leading-snug [mask-image:linear-gradient(to_bottom,black_70%,transparent)] max-md:[&>li:nth-child(n+8)]:hidden"
    >
      {shown.length === 0 && <li className="text-zinc-600">aguardando eventos…</li>}
      {shown.map((e, i) => {
        const tone = TONE[e.tone];
        return (
          <li key={e.id} className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-2.5">
            <time dateTime={e.at} className="text-zinc-600 tabular-nums">
              {time(e.at)}
            </time>
            <span aria-hidden style={{ color: tone.color }}>
              {tone.mark}
            </span>
            <span className="min-w-0 text-zinc-400">
              <span className="mr-2 inline-flex items-center gap-1.5 text-zinc-200">
                {e.room !== "system" && <span aria-hidden className="inline-block h-1.5 w-1.5" style={{ background: ROOM_COLOR[e.room] }} />}
                {e.agent}
              </span>
              {i === 0 ? <Streamed text={e.text} /> : e.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
