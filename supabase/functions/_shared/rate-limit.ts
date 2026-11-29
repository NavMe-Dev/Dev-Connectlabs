export class FixedWindowRateLimiter {
  private readonly buckets = new Map<
    string,
    { started: number; count: number }
  >();

  constructor(
    private readonly maximum: number,
    private readonly windowMs: number,
  ) {}

  hit(key: string, now = Date.now()) {
    const current = this.buckets.get(key);
    if (!current || now - current.started >= this.windowMs) {
      this.buckets.set(key, { started: now, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    current.count += 1;
    return {
      allowed: current.count <= this.maximum,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((this.windowMs - (now - current.started)) / 1000),
      ),
    };
  }
}
