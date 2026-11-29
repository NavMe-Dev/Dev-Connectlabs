import { useEffect, useRef, useState } from "react";
import {
  approveGuidedTourMedia,
  downloadGuidedTourMedia,
  guidedTourAssetBlockers,
  guidedTourScriptHash,
  listGuidedTourMedia,
  type GuidedTourMediaAsset,
} from "../lib/guided-tour-media";
import "./NarrationApprovalPanel.css";

function withTimeout<T>(request: Promise<T>, label: string): Promise<T> {
  let timer: number | undefined;
  return Promise.race([
    request,
    new Promise<T>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(label)), 20_000);
    }),
  ]).finally(() => {
    if (timer !== undefined) window.clearTimeout(timer);
  });
}

export function NarrationApprovalPanel({
  tourId,
  stopId,
  title,
  scripts,
  saved = true,
  active = true,
  refreshKey = "",
  onAssetsChange,
}: {
  tourId: string;
  buildingId: string;
  stopId: string;
  title: string;
  scripts: Partial<Record<string, string>>;
  tracks?: Partial<Record<string, unknown>>;
  initialLanguage?: string;
  initialVoice?: string;
  saved?: boolean;
  active?: boolean;
  refreshKey?: string;
  onAssetsChange?: (assets: GuidedTourMediaAsset[]) => void;
}) {
  const [assets, setAssets] = useState<GuidedTourMediaAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [playback, setPlayback] = useState<{
    assetId: string;
    url: string;
  } | null>(null);
  const [listened, setListened] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const callback = useRef(onAssetsChange);
  callback.current = onAssetsChange;
  const script = scripts["en-US"] || "";
  const hash = guidedTourScriptHash(script);
  // An older recording is never presented as the current description's audio.
  const asset = assets.find(
    (item) =>
      item.tour_id === tourId &&
      item.stop_id === stopId &&
      item.language === "en-US" &&
      item.voice === "female" &&
      item.script_hash === hash &&
      !item.revoked_at,
  );

  async function refresh() {
    const next = await withTimeout(
      listGuidedTourMedia(tourId),
      "Loading saved narration timed out. Reconnect to retry.",
    );
    setAssets(next);
    callback.current?.(next);
    return next;
  }

  useEffect(() => {
    if (!active) return;
    let current = true;
    void withTimeout(
      listGuidedTourMedia(tourId),
      "Loading saved narration timed out. Reconnect to retry.",
    )
      .then((next) => {
        if (!current) return;
        setAssets(next);
        callback.current?.(next);
      })
      .catch((error) => {
        if (!current) return;
        setIsError(true);
        setMessage(
          error instanceof Error
            ? error.message
            : "Saved narration could not be loaded.",
        );
      });
    return () => {
      current = false;
    };
  }, [tourId, refreshKey, active]);

  useEffect(() => {
    setListened(false);
    setRightsConfirmed(false);
    setReviewed(false);
    setPlayback(null);
    setMessage("");
    setIsError(false);
    if (!active || !saved || !asset) return;
    let current = true;
    let objectUrl = "";
    void withTimeout(
      downloadGuidedTourMedia(asset),
      "Loading the recording timed out. Reconnect to retry.",
    )
      .then((recording) => {
        if (!current) return;
        objectUrl = URL.createObjectURL(recording);
        setPlayback({ assetId: asset.id, url: objectUrl });
      })
      .catch((error) => {
        if (!current) return;
        setIsError(true);
        setMessage(
          error instanceof Error
            ? error.message
            : "The recording could not be loaded.",
        );
      });
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [tourId, stopId, hash, asset?.id, active, saved]);

  const blockers = asset
    ? guidedTourAssetBlockers(asset, script).filter(
        (blocker) =>
          blocker !==
          "An authorized administrator must review and approve this revision.",
      )
    : [];
  const approved =
    asset?.approval_status === "approved" &&
    Boolean(asset.approved_at && asset.approved_by);
  const currentPlayback =
    asset && saved && playback?.assetId === asset.id ? playback.url : "";

  return (
    <section
      className="narration-approval"
      aria-label={`English female audio approval for ${title}`}
    >
      <h4>English female audio · {title}</h4>
      {message && (
        <p
          role={isError ? "alert" : "status"}
          className={
            isError ? "narration-approval-error" : "narration-approval-success"
          }
        >
          {message}
        </p>
      )}
      {asset && saved ? (
        <>
          {currentPlayback ? (
            <audio
              key={asset.id}
              controls
              src={currentPlayback}
              preload="metadata"
              aria-label="English female narration preview"
              onEnded={() => setListened(true)}
              onError={() => {
                setListened(false);
                setIsError(true);
                setMessage(
                  "Audio playback failed; this recording cannot be approved.",
                );
              }}
            />
          ) : (
            !isError && <p role="status">Loading audio…</p>
          )}
          <details className="narration-caption-review">
            <summary>Captions and voice rights</summary>
            <section aria-label="Generated captions">
              {asset.captions.map((caption, index) => (
                <p key={index}>{caption.text}</p>
              ))}
            </section>
            {asset.rights.source && <p>Voice source: {asset.rights.source}</p>}
            {asset.rights.license && (
              <p>Usage rights: {asset.rights.license}</p>
            )}
          </details>
          {!approved && (
            <>
              <label className="narration-approval-check">
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(event) => setRightsConfirmed(event.target.checked)}
                />
                I confirm the documented voice usage rights permit this
                publication.
              </label>
              <label className="narration-approval-check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                I reviewed this English script, recording, and generated
                captions.
              </label>
            </>
          )}
          <p role="status">
            {approved
              ? "Narration approved · audio ready"
              : blockers.length
                ? blockers.join(" ")
                : "Listen and approve this narration."}
          </p>
          <button
            type="button"
            className="button primary"
            disabled={
              busy ||
              approved ||
              !saved ||
              !listened ||
              !reviewed ||
              !rightsConfirmed ||
              blockers.length > 0 ||
              !currentPlayback
            }
            onClick={() => {
              if (
                busy ||
                !asset ||
                !saved ||
                !listened ||
                !reviewed ||
                !rightsConfirmed ||
                blockers.length
              )
                return;
              setBusy(true);
              setMessage("");
              setIsError(false);
              void (async () => {
                try {
                  await approveGuidedTourMedia(asset);
                  await refresh();
                  setMessage(
                    "English female narration approved for this description.",
                  );
                } catch (error) {
                  setIsError(true);
                  setMessage(
                    error instanceof Error
                      ? error.message
                      : "Narration approval failed. Retry after reconnecting.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            Approve Narration
          </button>
          {!listened && !approved && (
            <p className="narration-approval-note">
              Listen to the recording through to the end before approving.
            </p>
          )}
        </>
      ) : (
        <p role="status">
          {saved
            ? "The audio player appears automatically when narration is ready."
            : "Audio updates after your description is saved."}
        </p>
      )}
    </section>
  );
}
