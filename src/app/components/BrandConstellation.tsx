/**
 * Conexão visual entre a AXIOM e os três produtos que ela opera.
 * SVG estático; os pulsos nas linhas são CSS (.link-pulse) e somem no celular e
 * com prefers-reduced-motion.
 */

const PRODUCTS = [
  { name: "Kinetix", what: "treino e alunos", color: "var(--color-mark-kinetix)", room: "kinetix-fit" },
  { name: "Norte Finanças", what: "finanças pessoais", color: "var(--color-mark-norte)", room: "norte-financas" },
  { name: "Arremate AI", what: "leilões de imóveis", color: "var(--color-mark-arremate)", room: "arremate-ai" },
] as const;

/** Desktop: núcleo à esquerda, leque de três linhas até os produtos à direita. */
function Fan() {
  const ys = [56, 160, 264];
  return (
    <svg viewBox="0 0 520 320" className="hidden h-auto w-full lg:block" role="img" aria-labelledby="constellation-title">
      <title id="constellation-title">AXIOM conectada a Kinetix, Norte Finanças e Arremate AI</title>
      <defs>
        <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.8" fill="rgba(255,255,255,0.10)" />
        </pattern>
      </defs>
      <rect x="0.5" y="0.5" width="519" height="319" fill="url(#dots)" stroke="rgba(255,255,255,0.08)" />

      {ys.map((y, i) => {
        const d = `M 132 160 C 220 160, 220 ${y}, 300 ${y}`;
        return (
          <g key={y}>
            <path d={d} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
            <path
              d={d}
              pathLength={1}
              fill="none"
              style={{ stroke: PRODUCTS[i].color, ["--d" as string]: `${i * 0.6}s` }}
              strokeWidth="1.5"
              strokeLinecap="round"
              className="link-pulse"
            />
          </g>
        );
      })}

      {/* núcleo */}
      <rect x="28" y="124" width="104" height="72" fill="#07090b" stroke="rgba(0,210,255,0.55)" />
      <text x="80" y="156" textAnchor="middle" className="fill-white font-display" fontSize="18" fontWeight="700" letterSpacing="2">
        AXIOM
      </text>
      <text x="80" y="178" textAnchor="middle" fill="#71717a" fontSize="10" style={{ fontFamily: "var(--font-mono)" }}>
        agent harness
      </text>

      {PRODUCTS.map((p, i) => (
        <g key={p.name} transform={`translate(300 ${ys[i] - 30})`}>
          <rect x="0.5" y="0.5" width="200" height="59" fill="#07090b" stroke="rgba(255,255,255,0.14)" />
          <rect x="16" y="18" width="8" height="8" style={{ fill: p.color }} />
          <text x="34" y="27" className="fill-white font-display" fontSize="15" fontWeight="500">
            {p.name}
          </text>
          <text x="16" y="46" fill="#a1a1aa" fontSize="11" style={{ fontFamily: "var(--font-mono)" }}>
            {p.what}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Celular: barramento horizontal curto, três nós em linha. */
function Bus() {
  return (
    <ul className="grid max-w-2xl grid-cols-3 border-t border-white/10 lg:hidden" aria-label="Produtos operados pela AXIOM">
      {PRODUCTS.map((p) => (
        <li key={p.name} className="relative pt-4 pr-2">
          <span aria-hidden className="absolute left-0 top-0 h-3 w-px bg-white/20" />
          <span className="flex items-center gap-2 font-display text-sm text-white">
            <span aria-hidden className="h-2 w-2 shrink-0" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="mt-1 block font-mono text-[11px] leading-tight text-zinc-400">{p.what}</span>
        </li>
      ))}
    </ul>
  );
}

export default function BrandConstellation() {
  return (
    <div>
      <Fan />
      <Bus />
    </div>
  );
}
