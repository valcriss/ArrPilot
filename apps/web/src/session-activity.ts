import { useEffect } from "react";
/** Foreground human activity only; no heartbeat timer or background poll.
 * Server independently checks cookie, origin, account, idle and absolute expiry. */
export function useWebSessionActivity(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let last = -Infinity,
      pending: AbortController | null = null,
      alive = true;
    function activity(event: Event) {
      if (
        !alive ||
        !event.isTrusted ||
        document.visibilityState !== "visible" ||
        !document.hasFocus() ||
        pending
      )
        return;
      const at = performance.now();
      if (!Number.isFinite(at) || at < last || at - last < 60_000) return;
      last = at;
      const controller = new AbortController();
      pending = controller;
      void (async () => {
        try {
          const response = await fetch("/api/v1/private/web-session/activity", {
            method: "POST",
            credentials: "same-origin",
            mode: "same-origin",
            redirect: "error",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: controller.signal,
          });
          if (response.status === 401 && alive && !controller.signal.aborted)
            window.location.assign("/login");
        } catch {
          /* No access is extended on transport failure. */
        } finally {
          if (pending === controller) pending = null;
        }
      })();
    }
    document.addEventListener("pointerdown", activity, {
      capture: true,
      passive: true,
    });
    document.addEventListener("keydown", activity, {
      capture: true,
      passive: true,
    });
    return () => {
      alive = false;
      pending?.abort();
      document.removeEventListener("pointerdown", activity, true);
      document.removeEventListener("keydown", activity, true);
    };
  }, [enabled]);
}
