export const EXPERIENCE_IDLE_MS = 300_000;
export const EXPERIENCE_PROTECTION_LIMIT_MS = 15 * 60_000;

type Timer = ReturnType<typeof setTimeout>;

/** A tab-local visitor lifecycle. Date.now survives background timer throttling. */
export function createExperienceSession({
  onExpire,
  onRenew,
  now = () => Date.now(),
  schedule = (callback, delay) => setTimeout(callback, delay),
  cancel = (timer) => clearTimeout(timer),
  timeoutMs = EXPERIENCE_IDLE_MS,
  protectionLimitMs = EXPERIENCE_PROTECTION_LIMIT_MS,
}: {
  onExpire: () => void;
  onRenew: () => void;
  now?: () => number;
  schedule?: (callback: () => void, delay: number) => Timer;
  cancel?: (timer: Timer) => void;
  timeoutMs?: number;
  protectionLimitMs?: number;
}) {
  let lastActivity = now();
  let expired = false;
  let disposed = false;
  let timer: Timer | undefined;
  const protection = new Map<string, { token: string; until: number }>();

  function clearTimer() {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
  }
  function arm() {
    clearTimer();
    if (disposed || expired) return;
    const current = now();
    for (const [source, entry] of protection)
      if (entry.until <= current) protection.delete(source);
    const until = protection.size
      ? Math.min(...[...protection.values()].map((entry) => entry.until))
      : lastActivity + timeoutMs;
    timer = schedule(check, Math.max(1, until - current));
  }
  function check() {
    timer = undefined;
    if (disposed || expired) return;
    const current = now();
    for (const [source, entry] of protection)
      if (entry.until <= current) protection.delete(source);
    if (protection.size) {
      arm();
      return;
    }
    if (current - lastActivity >= timeoutMs) {
      expired = true;
      onExpire();
    } else arm();
  }
  arm();
  return {
    get expired() {
      return expired;
    },
    /** The caller consumes an event when this returns true. */
    activity() {
      if (disposed) return false;
      if (!expired) check();
      if (expired) {
        expired = false;
        protection.clear();
        lastActivity = now();
        onRenew();
        arm();
        return true;
      }
      lastActivity = now();
      if (!protection.size) arm();
      return false;
    },
    check,
    setProtected(source: string, active: boolean, token = "") {
      if (disposed || expired) return;
      const wasProtected = protection.size > 0;
      if (active) {
        const prior = protection.get(source);
        if (!prior || prior.token !== token)
          protection.set(source, {
            token,
            until: now() + protectionLimitMs,
          });
      } else protection.delete(source);
      if (wasProtected && !protection.size) lastActivity = now();
      arm();
    },
    dispose() {
      disposed = true;
      protection.clear();
      clearTimer();
    },
  };
}
