import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { GuidedTourAutomatedNarration } from "../../src/components/GuidedTourAutomatedNarration";
import { NarrationApprovalPanel } from "../../src/components/NarrationApprovalPanel";
import type { TourLanguage, TourTrack } from "../../src/lib/narrated-tour";

type Snapshot = {
  tourId: string;
  stopId: string;
  buildingId: string;
  revision: number;
  tracks: Partial<Record<TourLanguage, TourTrack>>;
  generationVoice: "female" | "male" | "both";
  mediaIds: string[];
};

/** Actual production narration components; all API responses originate from
 * the local service and real isolated SQL, never fabricated translation/media. */
function LocalNarrationAdminHarness() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [script, setScript] = useState("");
  const [voice, setVoice] = useState<"female" | "male" | "both">("both");
  const [saved, setSaved] = useState(true);
  const [message, setMessage] = useState("");
  const [refreshes, setRefreshes] = useState(0);
  async function refresh() {
    const response = await fetch("/__local-narration-admin/snapshot", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Local SQL snapshot unavailable.");
    const next = (await response.json()) as Snapshot;
    setSnapshot(next);
    setScript(next.tracks["en-US"]?.narration || "");
    setVoice(next.generationVoice);
    setSaved(true);
  }
  useEffect(() => {
    void refresh().catch((error) => setMessage(error.message));
  }, []);
  if (!snapshot)
    return <p role="status">{message || "Loading the local C-3 SQL draft…"}</p>;
  return (
    <main>
      <h1>C-3 local administration integration QA</h1>
      <p>
        This is an isolated SQL copy with fixture authentication. Voice rights
        and native-language review remain pending. Nothing is published.
      </p>
      <p>
        Saved revision {snapshot.revision} ·{" "}
        <output aria-label="Saved language count">
          {Object.keys(snapshot.tracks).length}
        </output>{" "}
        saved languages ·{" "}
        <output aria-label="Saved recording count">
          {snapshot.mediaIds.length}
        </output>{" "}
        saved recordings
      </p>
      <output aria-label="Completed server refreshes">{refreshes}</output>
      <button
        type="button"
        disabled={saved}
        onClick={() =>
          void (async () => {
            const response = await fetch("/__local-narration-admin/save", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ script, voice }),
            });
            if (!response.ok)
              throw new Error("The local English draft could not be saved.");
            await refresh();
          })().catch((error) => setMessage(error.message))
        }
      >
        Save English script and voice
      </button>
      {message && <p role="alert">{message}</p>}
      <GuidedTourAutomatedNarration
        tourId={snapshot.tourId}
        stopId={snapshot.stopId}
        title="C-3"
        script={script}
        generationVoice={voice}
        saved={saved}
        active
        onScriptChange={(next) => {
          setScript(next);
          setSaved(false);
        }}
        onVoiceChange={(next) => {
          setVoice(next);
          setSaved(false);
        }}
        onComplete={async () => {
          await refresh();
          setRefreshes((value) => value + 1);
        }}
      />
      <NarrationApprovalPanel
        tourId={snapshot.tourId}
        buildingId={snapshot.buildingId}
        stopId={snapshot.stopId}
        title="C-3"
        scripts={Object.fromEntries(
          Object.entries(snapshot.tracks).map(([language, track]) => [
            language,
            track?.narration || "",
          ]),
        )}
        tracks={snapshot.tracks}
        saved={saved}
        refreshKey={snapshot.mediaIds.join(":")}
      />
    </main>
  );
}
export function mountLocalNarrationAdminHarness() {
  createRoot(document.getElementById("root")!).render(
    <LocalNarrationAdminHarness />,
  );
}
