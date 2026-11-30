/**
 * Backoff exponencial com teto e jitter: 1s, 2s, 4s, 8s... até `max`.
 * O jitter (±`jitter` do valor) evita que várias abas reconectem no mesmo instante.
 */
export function backoffDelay(
  attempt: number,
  { base = 1000, max = 30_000, jitter = 0.2 }: { base?: number; max?: number; jitter?: number } = {},
  random: () => number = Math.random,
): number {
  const exp = Math.min(max, base * 2 ** Math.max(0, attempt));
  const spread = exp * jitter * (random() * 2 - 1);
  return Math.round(Math.min(max, Math.max(base / 2, exp + spread)));
}
