import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExperienceSession,
  EXPERIENCE_IDLE_MS,
} from "./experience-session";

afterEach(() => {
  vi.useRealTimers();
});

describe("public experience session", () => {
  function setup() {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T00:00:00Z"));
    const onExpire = vi.fn();
    const onRenew = vi.fn();
    const session = createExperienceSession({ onExpire, onRenew });
    return { session, onExpire, onRenew };
  }

  it("expires at five minutes, never reloads repeatedly, and consumes the return action", () => {
    const { session, onExpire, onRenew } = setup();
    vi.advanceTimersByTime(EXPERIENCE_IDLE_MS - 1_000);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(onExpire).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(EXPERIENCE_IDLE_MS * 3);
    expect(onExpire).toHaveBeenCalledOnce();
    expect(session.activity()).toBe(true);
    expect(onRenew).toHaveBeenCalledOnce();
    expect(session.expired).toBe(false);
    session.dispose();
  });

  it("uses elapsed wall time when a background timer is throttled", () => {
    const { session, onExpire } = setup();
    vi.setSystemTime(Date.now() + EXPERIENCE_IDLE_MS + 1);
    session.check();
    expect(onExpire).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("keeps an advancing tour active but resumes ordinary monitoring when paused", () => {
    const { session, onExpire } = setup();
    session.setProtected("tour", true, "narrating:0:0");
    vi.advanceTimersByTime(EXPERIENCE_IDLE_MS + 1);
    expect(onExpire).not.toHaveBeenCalled();
    session.setProtected("tour", false);
    vi.advanceTimersByTime(EXPERIENCE_IDLE_MS - 1);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("does not let stalled playback protect a session forever", () => {
    const { session, onExpire } = setup();
    session.setProtected("tour", true, "stalled");
    vi.advanceTimersByTime(15 * 60_000);
    expect(onExpire).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("keeps tabs independent and resets the deadline on activity", () => {
    const first = setup();
    const second = createExperienceSession({
      onExpire: vi.fn(),
      onRenew: vi.fn(),
    });
    vi.advanceTimersByTime(EXPERIENCE_IDLE_MS - 1_000);
    first.session.activity();
    vi.advanceTimersByTime(1_000);
    expect(first.onExpire).not.toHaveBeenCalled();
    expect(second.expired).toBe(true);
    first.session.dispose();
    second.dispose();
  });
});
