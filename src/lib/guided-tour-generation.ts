import { client } from "./client";
import { guidedTourScriptHash } from "./guided-tour-media";
import type { TourVoiceProfile } from "./tour-voice-catalog";
import type { TourLanguage } from "./narrated-tour";

export type GenerationJob = {
  id: string;
  stop_id: string;
  source_hash: string;
  status:
    "queued" | "running" | "completed" | "failed" | "needs_attention" | "stale";
  completed_units: number;
  total_units: number;
  error?: string | null;
  cancelled?: boolean;
  retryable?: boolean;
};

export type GuidedTourGenerationStatus = {
  enabled: boolean;
  configured: boolean;
  reason?: string;
  jobs: GenerationJob[];
  worker?: {
    online: boolean;
    lastSeenAt?: string | null;
    provider?: string;
  };
};

export function generationJobIsActive(job: GenerationJob): boolean {
  return (
    !job.cancelled && (job.status === "queued" || job.status === "running")
  );
}

type GenerationTransport = (
  body: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

async function invokeGeneration(body: Record<string, unknown>) {
  // Local model inference stays in the separate administration worker. This
  // development-only override never embeds a service-role or worker secret.
  const localEndpoint = import.meta.env.DEV
    ? String(import.meta.env.VITE_GUIDED_TOUR_GENERATION_URL || "").trim()
    : "";
  if (localEndpoint) {
    const target = new URL(localEndpoint, window.location.origin);
    if (
      !["http:", "https:"].includes(target.protocol) ||
      (target.origin !== window.location.origin &&
        !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
    )
      throw new Error(
        "The local narration endpoint must use this origin or loopback.",
      );
    const { data } = await client().auth.getSession();
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(data.session?.access_token
          ? { Authorization: `Bearer ${data.session.access_token}` }
          : {}),
      },
      body: JSON.stringify(body),
      credentials: "omit",
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || typeof result?.error === "string")
      throw new Error(
        result?.error || "The local narration worker is unavailable.",
      );
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error("The generation service returned no confirmation.");
    return result as Record<string, unknown>;
  }
  const { data, error } = await client().functions.invoke(
    "guided-tour-generation",
    { body },
  );
  let explanation = typeof data?.error === "string" ? data.error : "";
  if (error && !explanation && error.context instanceof Response) {
    try {
      const detail = await error.context.clone().json();
      if (typeof detail.error === "string") explanation = detail.error;
    } catch {
      // A failed network response may not contain a validation explanation.
    }
  }
  if (error || explanation)
    throw new Error(
      explanation ||
        "Automated narration is unavailable. Check the reviewed generation service configuration.",
    );
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("The generation service returned no confirmation.");
  return data as Record<string, unknown>;
}

/** Injectable transport keeps the browser workflow testable without provider calls. */
export function createGuidedTourGeneration(
  transport: GenerationTransport = invokeGeneration,
) {
  const confirmedJob = (result: Record<string, unknown>) => {
    if (
      !result.job ||
      typeof result.job !== "object" ||
      typeof (result.job as GenerationJob).id !== "string"
    )
      throw new Error(
        "The generation request was not confirmed. Refresh its saved status before retrying.",
      );
    return result.job as GenerationJob;
  };
  return {
    async status(tourId: string): Promise<GuidedTourGenerationStatus> {
      const result = await transport({ action: "status", tourId });
      if (
        typeof result.enabled !== "boolean" ||
        typeof result.configured !== "boolean" ||
        !Array.isArray(result.jobs)
      )
        throw new Error("Generation status could not be confirmed.");
      return result as GuidedTourGenerationStatus;
    },
    async enqueue(input: {
      tourId: string;
      stopId: string;
      script: string;
      voices: TourVoiceProfile[];
      requestId: string;
    }): Promise<{ job: GenerationJob; reused: boolean }> {
      if (!input.script.trim())
        throw new Error("Enter and save an English narration script first.");
      const voices = [...new Set(input.voices)].sort();
      if (
        !voices.length ||
        voices.some((voice) => voice !== "female" && voice !== "male")
      )
        throw new Error("Choose a female voice, male voice, or both voices.");
      const result = await transport({
        action: "enqueue",
        tourId: input.tourId,
        stopId: input.stopId,
        sourceHash: guidedTourScriptHash(input.script),
        voices,
        requestId: input.requestId,
      });
      if (
        !result.job ||
        typeof result.job !== "object" ||
        typeof (result.job as GenerationJob).id !== "string" ||
        typeof result.reused !== "boolean"
      )
        throw new Error(
          "The generation request was not confirmed. Retry to check the same request before starting another.",
        );
      return result as { job: GenerationJob; reused: boolean };
    },
    async cancel(tourId: string, jobId: string): Promise<GenerationJob> {
      return confirmedJob(await transport({ action: "cancel", tourId, jobId }));
    },
    async retry(tourId: string, jobId: string): Promise<GenerationJob> {
      return confirmedJob(await transport({ action: "retry", tourId, jobId }));
    },
    async generate(input: {
      tourId: string;
      stopId: string;
      script: string;
      voice: "female";
      language: "en-US";
      requestId: string;
    }): Promise<{ job: GenerationJob; reused: boolean }> {
      if (!input.script.trim())
        throw new Error("Enter and save a description first.");
      if (input.language !== "en-US" || input.voice !== "female")
        throw new Error("Only English female narration is available.");
      const { script, ...request } = input;
      const result = await transport({
        action: "generate",
        ...request,
        sourceHash: guidedTourScriptHash(script),
      });
      confirmedJob(result);
      if (typeof result.reused !== "boolean")
        throw new Error(
          "The generation request was not confirmed. Retrying the saved request is safe.",
        );
      return result as { job: GenerationJob; reused: boolean };
    },
    async regenerate(input: {
      tourId: string;
      stopId: string;
      script: string;
      voice: TourVoiceProfile;
      language: TourLanguage;
      requestId: string;
    }): Promise<{ job: GenerationJob; reused: boolean }> {
      if (!input.script.trim())
        throw new Error("Enter and save an English narration script first.");
      if (input.language !== "en-US" || input.voice !== "female")
        throw new Error(
          "Only English (United States) female narration is available for this release.",
        );
      const { script, ...request } = input;
      const result = await transport({
        action: "regenerate",
        ...request,
        sourceHash: guidedTourScriptHash(script),
      });
      confirmedJob(result);
      if (typeof result.reused !== "boolean")
        throw new Error(
          "The regeneration request was not confirmed. Refresh its saved status before retrying.",
        );
      return result as { job: GenerationJob; reused: boolean };
    },
  };
}

export const guidedTourGeneration = createGuidedTourGeneration();
