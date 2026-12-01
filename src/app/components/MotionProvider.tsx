"use client";

import { MotionConfig } from "framer-motion";

/**
 * Com prefers-reduced-motion, o Framer Motion deixa de animar transform e layout
 * (deslizes, escalas, molas) e mantém só opacidade e cor. Valores ligados ao scroll
 * (`style={{ scale }}` etc.) não passam por aqui: cada componente trata os seus.
 */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
