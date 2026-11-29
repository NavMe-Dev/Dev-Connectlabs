import { useEffect, useRef, useState } from "react";
import {
  generationJobIsActive,
  guidedTourGeneration,
  type GenerationJob,
  type GuidedTourGenerationStatus,
} from "../lib/guided-tour-generation";
import { guidedTourScriptHash } from "../lib/guided-tour-media";
import "./GuidedTourAutomatedNarration.css";

const stateLabels: Record<GenerationJob["status"], string> = {
  queued: "Audio generation queued",
  running: "Generating audio…",
  completed: "Audio ready for review",
  failed: "Audio generation failed",
  needs_attention: "Audio generation needs attention",
  stale: "Description changed — preparing the current recording",
};

export function GuidedTourAutomatedNarration({
  tourId,
  stopId,
  title,
  script,
  saved,
  active,
  saveStatus,
  hasRecording = false,
  automaticGeneration = true,
  onScriptChange,
  onFinishEditing,
  onComplete,
}: {
  tourId: string;
  stopId: string;
  title: string;
  script: string;
  saved: boolean;
  active: boolean;
  saveStatus?: string;
  hasRecording?: boolean;
  automaticGeneration?: boolean;
  onScriptChange: (script: string) => void;
  onFinishEditing?: () => void;
  onComplete: (completedTourId: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<GuidedTourGenerationStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [pollRevision, setPollRevision] = useState(0);
  const callback = useRef(onComplete);
  callback.current = onComplete;
  const completed = useRef(new Set<string>());
  const canRefresh = useRef(saved);
  canRefresh.current = saved;
  const pendingRefresh = useRef(false);
  const inFlight = useRef(false);
  const request = useRef<{ fingerprint: string; id: string } | null>(null);
  const retryAfter = useRef(0);
  const failures = useRef(0);
  const currentHash = guidedTourScriptHash(script);
  const currentJobs = (status?.jobs || []).filter(
    (job) => job.stop_id === stopId && job.source_hash === currentHash,
  );
  const activeJob = currentJobs.find(generationJobIsActive);
  const latestJob = activeJob || currentJobs[0];

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let loading = false;
    const poll = async () => {
      if (document.visibilityState === "hidden" || loading) return;
      loading = true;
      try {
        const result = await guidedTourGeneration.status(tourId);
        if (!mounted) return;
        setStatus(result);
        setMessage((previous) =>
          previous.startsWith("The narration service is unreachable.")
            ? ""
            : previous,
        );
        setPollRevision((value) => value + 1);
        const newlyCompleted = result.jobs.filter(
          (job) => job.status === "completed" && !completed.current.has(job.id),
        );
        if (newlyCompleted.length) pendingRefresh.current = true;
        // A worker response must never overwrite an unsaved description.
        if (pendingRefresh.current && canRefresh.current) {
          await callback.current(tourId);
          if (!mounted) return;
          newlyCompleted.forEach((job) => completed.current.add(job.id));
          pendingRefresh.current = false;
        }
      } catch {
        if (mounted) {
          setStatus(null);
          setMessage(
            "The narration service is unreachable. Your description and queued work are saved; generation resumes when the connection returns.",
          );
        }
      } finally {
        loading = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    const resume = () => void poll();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [active, tourId, refresh]);

  async function generate(regenerate = false) {
    if (
      !saved ||
      !status?.enabled ||
      activeJob ||
      inFlight.current ||
      !script.trim()
    )
      return;
    const fingerprint = `${tourId}:${stopId}:${currentHash}:${regenerate}`;
    if (request.current?.fingerprint !== fingerprint)
      request.current = { fingerprint, id: crypto.randomUUID() };
    inFlight.current = true;
    setSubmitting(true);
    setMessage("");
    try {
      const input = {
        tourId,
        stopId,
        script,
        language: "en-US" as const,
        voice: "female" as const,
        requestId: request.current.id,
      };
      const result =
        await guidedTourGeneration[regenerate ? "regenerate" : "generate"](
          input,
        );
      request.current = null;
      failures.current = 0;
      retryAfter.current = 0;
      setStatus((previous) =>
        previous
          ? {
              ...previous,
              jobs: [
                result.job,
                ...previous.jobs.filter((job) => job.id !== result.job.id),
              ],
            }
          : previous,
      );
      if (result.job.status === "completed") {
        pendingRefresh.current = true;
      }
      setRefresh((value) => value + 1);
    } catch (error) {
      failures.current += 1;
      retryAfter.current =
        Date.now() + Math.min(60_000, 5000 * 2 ** (failures.current - 1));
      setMessage(
        error instanceof Error
          ? error.message
          : "Audio could not be queued. Retrying automatically.",
      );
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (
      automaticGeneration &&
      active &&
      saved &&
      status?.enabled &&
      !hasRecording &&
      !activeJob &&
      !latestJob &&
      !submitting &&
      script.trim() &&
      script.length <= 2400 &&
      Date.now() >= retryAfter.current
    )
      void generate();
  }, [
    automaticGeneration,
    active,
    saved,
    status,
    hasRecording,
    currentHash,
    submitting,
    pollRevision,
  ]);

  let generationStatus = !script.trim()
    ? "Enter a description to create narration."
    : !saved
      ? "Audio will update after the description is saved."
      : submitting
        ? "Queuing audio…"
        : latestJob
          ? stateLabels[latestJob.status]
          : hasRecording
            ? "Audio ready for review"
            : "Preparing audio…";
  if (
    status?.worker?.online === false &&
    !hasRecording &&
    saved &&
    script.trim()
  )
    generationStatus =
      "Generation worker offline. Saved narration is queued and resumes automatically when the worker reconnects.";
  if (status && !status.enabled)
    generationStatus =
      status.reason ||
      "Audio generation is not configured. Your description is saved; an administrator must restore the generation service.";

  return (
    <section
      className="guided-tour-automated-narration"
      aria-label="English female narration"
    >
      <h3>Narration · {title}</h3>
      <label>
        Description
        <textarea
          rows={5}
          maxLength={2400}
          value={script}
          onChange={(event) => onScriptChange(event.target.value)}
          onBlur={onFinishEditing}
        />
      </label>
      <p role="status" aria-label="Description saving status">
        {saveStatus || (saved ? "Description saved" : "Saving description…")}
      </p>
      <p role="status" aria-label="Audio generation status">
        {generationStatus}
      </p>
      {latestJob?.error && latestJob.status !== "completed" && (
        <p role="status">{latestJob.error}</p>
      )}
      {message && <p role="status">{message}</p>}
      <button
        type="button"
        className="button secondary"
        disabled={
          !saved ||
          !status?.enabled ||
          Boolean(activeJob) ||
          submitting ||
          !script.trim() ||
          script.length > 2400
        }
        onClick={() => void generate(true)}
      >
        Regenerate Audio
      </button>
    </section>
  );
}
