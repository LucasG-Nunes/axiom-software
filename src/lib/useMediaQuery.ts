import { useCallback, useSyncExternalStore } from "react";

/** Assina uma media query. `serverValue` é o valor usado no servidor/hidratação. */
export function useMediaQuery(query: string, serverValue = true) {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

/**
 * prefers-reduced-motion do sistema. No servidor/hidratação vale `serverValue`
 * (false: o HTML sai com o layout normal e o cliente ajusta logo após hidratar).
 */
export function usePrefersReducedMotion(serverValue = false) {
  return useMediaQuery("(prefers-reduced-motion: reduce)", serverValue);
}
