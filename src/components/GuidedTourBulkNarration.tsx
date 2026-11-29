import { useEffect, useMemo, useState } from "react";
import { TOUR_LANGUAGES, type TourLanguage } from "../lib/narrated-tour";
import {
  guidedTourScriptHash,
  listGuidedTourMedia,
  type GuidedTourMediaAsset,
} from "../lib/guided-tour-media";
import {
  guidedTourGeneration,
  type GuidedTourGenerationStatus,
} from "../lib/guided-tour-generation";
import type { TourVoiceProfile } from "../lib/tour-voice-catalog";
import "./GuidedTourBulkNarration.css";

type BulkStop = {
  id: string;
  title: string;
  tracks: Partial<Record<TourLanguage, { narration?: string }>>;
};

/** An optional batch queues the same durable work as the single-stop editor.
 * Closing the tab never becomes the worker's job lifecycle. */
export function GuidedTourBulkNarration({
  tourId,
  stops,
  assets,
  saved,
  onAssetsChange,
}: {
  tourId: string;
  stops: BulkStop[];
  assets: GuidedTourMediaAsset[];
  saved: boolean;
  onAssetsChange: (assets: GuidedTourMediaAsset[]) => void;
}) {
  const [status, setStatus] = useState<GuidedTourGenerationStatus | null>(null);
  const [voice, setVoice] = useState<"female" | "male" | "both">("both");
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [running, setRunning] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  useEffect(() => {
    let active = true;
    void guidedTourGeneration
      .status(tourId)
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, [tourId]);
  const voices: TourVoiceProfile[] =
    voice === "both" ? ["female", "male"] : [voice];
  const queuedStops = useMemo(
    () =>
      stops.filter((stop) => {
        if (!stop.tracks["en-US"]?.narration?.trim()) return false;
        if (!onlyMissing) return true;
        return TOUR_LANGUAGES.some((language) =>
          voices.some((profile) => {
            const script = stop.tracks[language]?.narration || "";
            return (
              !script.trim() ||
              !assets.some(
                (asset) =>
                  asset.stop_id === stop.id &&
                  asset.language === language &&
                  asset.voice === profile &&
                  asset.script_hash === guidedTourScriptHash(script) &&
                  !asset.revoked_at,
              )
            );
          }),
        );
      }),
    [stops, assets, voice, onlyMissing],
  );
  async function queueAll() {
    if (!status?.enabled || !saved || running || !queuedStops.length) return;
    setRunning(true);
    setFailures([]);
    setMessage("");
    setProgress({ done: 0, total: queuedStops.length });
    const errors: string[] = [];
    for (let index = 0; index < queuedStops.length; index++) {
      const stop = queuedStops[index];
      try {
        await guidedTourGeneration.enqueue({
          tourId,
          stopId: stop.id,
          script: stop.tracks["en-US"]!.narration!,
          voices,
          requestId: crypto.randomUUID(),
        });
      } catch (error) {
        errors.push(
          `${stop.title}: ${error instanceof Error ? error.message : "Queue request failed."}`,
        );
      }
      setProgress({ done: index + 1, total: queuedStops.length });
    }
    setFailures(errors);
    setMessage(
      `${queuedStops.length - errors.length} stops queued. The local worker saves recordings automatically; every recording still requires review.`,
    );
    await listGuidedTourMedia(tourId)
      .then(onAssetsChange)
      .catch(() => {});
    setRunning(false);
  }
  return (
    <details className="guided-tour-bulk-narration">
      <summary>Advanced · queue narration for all stops</summary>
      <p>
        Each saved English script prepares all seven languages. Work remains in
        the persistent queue when this editor closes. Existing matching
        recordings are reused.
      </p>
      <label>
        Generated voices
        <select
          value={voice}
          disabled={running}
          onChange={(event) => setVoice(event.target.value as typeof voice)}
        >
          <option value="both">Female and male</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
      </label>
      <label className="guided-tour-bulk-option">
        <input
          type="checkbox"
          checked={onlyMissing}
          disabled={running}
          onChange={(event) => setOnlyMissing(event.target.checked)}
        />
        Queue only stops with missing recordings
      </label>
      <p>
        {queuedStops.length} stops · seven languages · {voices.length} voice{" "}
        {voices.length === 1 ? "profile" : "profiles"}
      </p>
      <button
        type="button"
        className="button secondary"
        disabled={!status?.enabled || !saved || !queuedStops.length || running}
        onClick={() => void queueAll()}
      >
        {running
          ? `Queuing ${progress.done} of ${progress.total} stops`
          : "Queue all stops"}
      </button>
      {!status?.enabled && (
        <p role="status">
          {status?.reason || "Local generation is not configured."}
        </p>
      )}
      {status?.worker?.online === false && (
        <p role="status">
          The local worker is offline. Queued work waits until it reconnects.
        </p>
      )}
      {running && <progress max={progress.total} value={progress.done} />}
      {message && <p role="status">{message}</p>}
      {failures.length > 0 && (
        <ul aria-label="Narration generation failures">
          {failures.map((failure, index) => (
            <li key={index}>{failure}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
