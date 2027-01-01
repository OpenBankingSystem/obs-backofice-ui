import { useEffect, useRef, useState } from "react";

/** The server ends an idle session after the same time, but only this hides what is left on the screen. */
export const IDLE_MS = 15 * 60_000;
export const WARNING_MS = 60_000;
/** Background refreshes prolong the session on the server, so they stop long before the limit. */
const WATCHING_MS = 5 * 60_000;
const KEY = "obs.backoffice.activity";
const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
let own = Date.now();

/** Tabs share one session, so work in any of them counts. */
function lastActivity(): number {
  let shared = 0;
  try { shared = Number(localStorage.getItem(KEY)) || 0; } catch { /* only this tab counts then */ }
  const now = Date.now();
  return Math.max(own, shared > now ? 0 : shared);
}
export function noteActivity(now = Date.now()): void {
  const before = own; own = now;
  if (now - before < 1000 && now >= before) return;
  try { localStorage.setItem(KEY, String(now)); } catch { /* only this tab counts then */ }
}
export const idleFor = (now = Date.now()): number => Math.max(0, now - lastActivity());
export const someoneIsHere = (): boolean => idleFor() < WATCHING_MS;

/** Seconds left once the end is near, otherwise null. Clock time is compared, so a sleeping computer counts as idle. */
export function useIdleLimit(active: boolean, onLimit: () => void): number | null {
  const [left, setLeft] = useState<number | null>(null);
  const limit = useRef(onLimit); limit.current = onLimit;
  useEffect(() => {
    setLeft(null); if (!active) return;
    let ended = false; own = 0; noteActivity();
    const check = () => {
      if (ended) return;
      const rest = IDLE_MS - idleFor();
      if (rest <= 0) { ended = true; setLeft(null); limit.current(); }
      else setLeft(rest <= WARNING_MS ? Math.ceil(rest / 1000) : null);
    };
    // The limit is checked first: waking the computer must not prolong a session that is already over.
    const act = () => { check(); if (!ended) { noteActivity(); setLeft(null); } };
    const timer = setInterval(check, 1000);
    for (const name of EVENTS) window.addEventListener(name, act, { passive: true, capture: true });
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); for (const name of EVENTS) window.removeEventListener(name, act, { capture: true }); document.removeEventListener("visibilitychange", check); };
  }, [active]);
  return left;
}
