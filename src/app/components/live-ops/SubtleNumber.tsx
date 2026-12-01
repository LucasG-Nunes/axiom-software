"use client";

import { useState } from "react";

/**
 * Number subtle change (transitions.dev #36): só os dígitos que mudaram trocam,
 * subindo quando o valor cresce. O `key` do wrapper muda a cada valor e reinicia a animação.
 */
export default function SubtleNumber({ value, format, className = "" }: { value: number; format: (n: number) => string; className?: string }) {
  const text = format(value);
  const [shown, setShown] = useState({ value, text, old: null as string | null, dir: 1 });
  // Estado derivado da prop (padrão documentado do React): guarda o texto anterior.
  if (shown.value !== value) setShown({ value, text, old: shown.text, dir: value < shown.value ? -1 : 1 });

  const { old, dir } = shown;
  const sameLength = old !== null && old.length === text.length;

  return (
    <span
      key={text}
      aria-label={text}
      className={`t-subtle-number ${old !== null ? "is-animating" : ""} ${className}`}
      style={{ ["--subtle-dir" as string]: dir }}
    >
      {[...text].map((ch, i) =>
        old === null || (sameLength && old[i] === ch) ? (
          <span key={i} aria-hidden>
            {ch}
          </span>
        ) : (
          <span key={i} aria-hidden className="t-subtle-slot">
            {sameLength && <span className="t-subtle-old">{old[i]}</span>}
            <span className="t-subtle-new">{ch}</span>
          </span>
        ),
      )}
    </span>
  );
}
