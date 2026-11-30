"use client";

import { useEffect, useRef, useState } from "react";
import { useAgentTelemetryStream, type AgentTelemetryStream } from "@/hooks/useAgentTelemetryStream";
import ActivityLog from "./ActivityLog";
import Room from "./Room";
import SubtleNumber from "./SubtleNumber";

type Phase = "idle" | "wire" | "live";

const intFmt = new Intl.NumberFormat("pt-BR");
const formatInt = (n: number) => intFmt.format(n);
const usdFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 3, maximumFractionDigits: 3 });
const formatUsd = (n: number) => usdFmt.format(n);

function ModeBadge({ stream }: { stream: AgentTelemetryStream }) {
  const live = stream.mode === "live";
  const label = live
    ? "ao vivo · harness"
    : stream.connection === "offline"
      ? "offline · simulação local"
      : stream.connection === "disabled"
        ? `simulação determinística · seed 0x${stream.seed.toString(16)}`
        : stream.connection === "reconnecting"
          ? "simulação · harness fora do ar, reconectando"
          : "simulação · conectando ao harness";
  return (
    <p
      role="status"
      className="inline-flex items-center gap-2 border border-white/10 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.15em] text-zinc-300"
    >
      <span
        aria-hidden
        className={`agent-dot relative h-[7px] w-[7px] rounded-full ${live ? "" : "border border-zinc-500"}`}
        data-status={live ? "working" : "idle"}
        style={live ? { background: "var(--color-status-working)", color: "var(--color-status-working)" } : undefined}
      />
      {label}
    </p>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-mono text-[11px] uppercase tracking-[0.15em] text-zinc-500">{label}</dt>
      <dd className="mt-1 font-display text-xl text-white md:text-2xl">{children}</dd>
    </div>
  );
}

export default function LiveOps() {
  const ref = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");

  // Visibilidade da seção: dispara o wireframe → reveal uma vez e pausa a simulação
  // (e as animações CSS) quando ela sai da tela. Nada de listener de scroll.
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // idle → wire (o contorno começa a ser desenhado) → live (reveal do conteúdo).
  // Com reduced motion, direto ao conteúdo.
  useEffect(() => {
    if (!inView || phase !== "idle") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const raf = requestAnimationFrame(() => setPhase(reduce ? "live" : "wire"));
    return () => cancelAnimationFrame(raf);
  }, [inView, phase]);

  useEffect(() => {
    if (phase !== "wire") return;
    const t = window.setTimeout(() => setPhase("live"), 1000);
    return () => window.clearTimeout(t);
  }, [phase]);

  const stream = useAgentTelemetryStream(undefined, { paused: !inView, maxLog: 30 });
  const [core, ...rest] = stream.rooms;

  return (
    <section
      ref={ref}
      id="live-ops"
      aria-labelledby="live-ops-title"
      data-phase={phase}
      data-paused={!inView}
      className="relative scroll-mt-8 border-t border-white/[0.06] bg-[#050505] bg-grid"
    >
      <div className="mx-auto w-full max-w-7xl px-5 py-20 md:px-6 md:py-28">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-brand-cyan">Axiom Live Ops</p>
            <h2 id="live-ops-title" className="mt-5 font-display text-4xl font-bold leading-[1.05] tracking-tight text-white md:text-5xl">
              Cinco salas, um time de agentes no turno.
            </h2>
            <p className="mt-5 text-base leading-relaxed text-zinc-400 md:text-lg">
              Cada sala é uma frente da AXIOM. Cada agente mostra a tarefa e o estado: working,
              verifying ou idle. O log registra cada passo, inclusive retries e falhas.
            </p>
          </div>
          <div className="flex flex-col items-start gap-5 lg:items-end">
            <ModeBadge stream={stream} />
            <dl className="grid grid-cols-3 gap-6 lg:text-right">
              <Stat label="eventos">
                <SubtleNumber value={stream.events} format={formatInt} />
              </Stat>
              <Stat label="tokens">
                <SubtleNumber value={stream.tokens} format={formatInt} />
              </Stat>
              <Stat label="custo">
                <SubtleNumber value={stream.costUsd} format={formatUsd} />
              </Stat>
            </dl>
          </div>
        </div>

        <div className="mt-10 grid gap-3 md:mt-12 md:gap-4 lg:grid-cols-12">
          <div className="grid gap-3 md:grid-cols-2 md:gap-4 lg:col-span-8 lg:auto-rows-fr lg:grid-cols-3">
            <Room room={core} index={0} wide />
            {rest.map((room, i) => (
              <Room key={room.id} room={room} index={i + 1} />
            ))}
          </div>

          <aside
            aria-label="Atividade em tempo real"
            style={{ ["--i" as string]: 5 }}
            className="room-frame frame-ticks relative flex flex-col border bg-[#07080a]/80 p-4 md:p-5 lg:col-span-4"
          >
            <header className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-300">
              <span>activity.log</span>
              <span className="text-zinc-500 normal-case tracking-normal">{stream.log.length}/30 linhas</span>
            </header>
            {/* O log ocupa o espaço que sobra: quem dita a altura da linha é a planta das salas */}
            <div className="relative mt-4 min-h-[15rem] flex-1">
              <div className="t-skel absolute inset-0 overflow-hidden">
                <div aria-hidden className="t-skel-skeleton space-y-3">
                  {[70, 55, 80, 45, 65].map((w) => (
                    <span key={w} className="block h-2 bg-white/[0.06]" style={{ width: `${w}%` }} />
                  ))}
                </div>
                <div className="t-skel-content">
                  <ActivityLog entries={stream.log} />
                </div>
              </div>
            </div>
            {stream.mode === "simulated" && (
              <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs leading-relaxed text-zinc-500">
                Sem conexão com o harness, a seção roda uma simulação determinística com as mesmas
                regras de estado: a mesma sequência a cada visita.
              </p>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
