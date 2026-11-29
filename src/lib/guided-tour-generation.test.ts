import { describe, expect, it, vi } from "vitest";
import {
  createGuidedTourGeneration,
  generationJobIsActive,
  type GenerationJob,
} from "./guided-tour-generation";
import { guidedTourScriptHash } from "./guided-tour-media";

const job: GenerationJob = {
  id: "job-one",
  stop_id: "C-3",
  source_hash: guidedTourScriptHash("Welcome to C-3."),
  status: "queued",
  completed_units: 0,
  total_units: 15,
};

describe("durable guided-tour generation client", () => {
  it("automatically generates or reuses only the exact saved English female description", async () => {
    const transport = vi.fn(async () => ({
      job: { ...job, status: "completed" },
      reused: true,
    }));
    const api = createGuidedTourGeneration(transport);
    const input = {
      tourId: "tour",
      stopId: "C-3",
      script: "Welcome to C-3.",
      voice: "female" as const,
      language: "en-US" as const,
      requestId: "same-saved-description",
    };
    await expect(api.generate(input)).resolves.toMatchObject({
      reused: true,
      job: { status: "completed" },
    });
    expect(transport).toHaveBeenCalledExactlyOnceWith({
      action: "generate",
      tourId: "tour",
      stopId: "C-3",
      voice: "female",
      language: "en-US",
      requestId: input.requestId,
      sourceHash: job.source_hash,
    });
    await expect(api.generate({ ...input, script: " " })).rejects.toThrow(
      "description first",
    );
    await expect(
      createGuidedTourGeneration(async () => ({})).generate(input),
    ).rejects.toThrow("not confirmed");
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("queues one all-language server job with exact source hash and deduplicated voices", async () => {
    const transport = vi.fn(async (_body: Record<string, unknown>) => ({
      job,
      reused: false,
    }));
    const api = createGuidedTourGeneration(transport);
    expect(
      await api.enqueue({
        tourId: "tour",
        stopId: "C-3",
        script: "Welcome to C-3.",
        voices: ["male", "female", "male"],
        requestId: "retry-safe-request",
      }),
    ).toEqual({ job, reused: false });
    expect(transport).toHaveBeenCalledExactlyOnceWith({
      action: "enqueue",
      tourId: "tour",
      stopId: "C-3",
      sourceHash: job.source_hash,
      voices: ["female", "male"],
      requestId: "retry-safe-request",
    });
    // Saved server content is authoritative; scripts and provider credentials
    // never travel in this enqueue request.
    expect(transport.mock.calls[0][0]).not.toHaveProperty("script");
  });

  it("recovers persisted progress from a fresh client without re-enqueueing", async () => {
    const transport = vi.fn(async (_body: Record<string, unknown>) => ({
      enabled: true,
      configured: true,
      jobs: [job],
    }));
    const first = createGuidedTourGeneration(transport);
    const second = createGuidedTourGeneration(transport);
    expect((await first.status("tour")).jobs).toEqual([job]);
    expect((await second.status("tour")).jobs).toEqual([job]);
    expect(
      transport.mock.calls.every(([body]) => body.action === "status"),
    ).toBe(true);
  });

  it("does not retry ambiguous failures or accept unconfirmed jobs", async () => {
    const transport = vi.fn(async () => {
      throw new Error("Response lost after commit");
    });
    const input = {
      tourId: "tour",
      stopId: "C-3",
      script: "Welcome.",
      voices: ["female" as const],
      requestId: "same-request",
    };
    await expect(
      createGuidedTourGeneration(transport).enqueue(input),
    ).rejects.toThrow("Response lost");
    expect(transport).toHaveBeenCalledTimes(1);
    await expect(
      createGuidedTourGeneration(async () => ({})).enqueue(input),
    ).rejects.toThrow("not confirmed");
  });

  it("requires a script, at least one supported voice and a confirmed status", async () => {
    const transport = vi.fn(async () => ({}));
    const api = createGuidedTourGeneration(transport);
    const input = {
      tourId: "tour",
      stopId: "C-3",
      script: " ",
      voices: ["female" as const],
      requestId: "request",
    };
    await expect(api.enqueue(input)).rejects.toThrow("English narration");
    await expect(
      api.enqueue({ ...input, script: "Welcome", voices: [] }),
    ).rejects.toThrow("Choose");
    expect(transport).not.toHaveBeenCalled();
    await expect(api.status("tour")).rejects.toThrow(
      "status could not be confirmed",
    );
    expect(generationJobIsActive(job)).toBe(true);
    expect(generationJobIsActive({ ...job, status: "needs_attention" })).toBe(
      false,
    );
  });

  it("keeps offline work queued and excludes cancelled jobs from active work", async () => {
    const worker = {
      online: false,
      lastSeenAt: null,
      provider: "local-chatterbox",
    };
    const api = createGuidedTourGeneration(async () => ({
      enabled: true,
      configured: true,
      worker,
      jobs: [job],
    }));
    expect((await api.status("tour")).worker).toEqual(worker);
    expect(generationJobIsActive({ ...job, cancelled: true })).toBe(false);
  });

  it("cancels and retries only the explicit saved job", async () => {
    const transport = vi.fn(async () => ({ job }));
    const api = createGuidedTourGeneration(transport);
    await expect(api.cancel("tour", job.id)).resolves.toEqual(job);
    await expect(api.retry("tour", job.id)).resolves.toEqual(job);
    expect(transport.mock.calls).toEqual([
      [{ action: "cancel", tourId: "tour", jobId: job.id }],
      [{ action: "retry", tourId: "tour", jobId: job.id }],
    ]);
    await expect(
      createGuidedTourGeneration(async () => ({})).cancel("tour", job.id),
    ).rejects.toThrow("not confirmed");
  });

  it("queues only English female regeneration with the saved source revision", async () => {
    const transport = vi.fn(async () => ({ job, reused: false }));
    const input = {
      tourId: "tour",
      stopId: "C-3",
      script: "Welcome to C-3.",
      voice: "female" as const,
      language: "en-US" as const,
      requestId: "selected-request",
    };
    await expect(
      createGuidedTourGeneration(transport).regenerate(input),
    ).resolves.toEqual({ job, reused: false });
    expect(transport).toHaveBeenCalledExactlyOnceWith({
      action: "regenerate",
      tourId: input.tourId,
      stopId: input.stopId,
      voice: input.voice,
      language: input.language,
      requestId: input.requestId,
      sourceHash: job.source_hash,
    });
    await expect(
      createGuidedTourGeneration(transport).regenerate({
        ...input,
        script: " ",
      }),
    ).rejects.toThrow("English narration");
    await expect(
      createGuidedTourGeneration(transport).regenerate({
        ...input,
        language: "ja-JP",
      }),
    ).rejects.toThrow("Only English");
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
