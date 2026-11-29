import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { GuidedTourAutomatedNarration } from "../../src/components/GuidedTourAutomatedNarration";
import { NarrationApprovalPanel } from "../../src/components/NarrationApprovalPanel";
import { listGuidedTourMedia } from "../../src/lib/guided-tour-media";

function Harness() {
  const [script, setScript] = useState("Welcome to C-3.");
  const [saved, setSaved] = useState(true);
  const [active, setActive] = useState(true);
  const [completed, setCompleted] = useState(0);
  useEffect(() => {
    if (saved) return;
    const timer = window.setTimeout(() => setSaved(true), 900);
    return () => window.clearTimeout(timer);
  }, [script, saved]);
  return (
    <main style={{ maxWidth: 650, margin: "0 auto" }}>
      <button onClick={() => setSaved(true)}>Save English script</button>
      <button onClick={() => setActive(!active)}>Toggle narration tab</button>
      <output aria-label="Completed refreshes">{completed}</output>
      <GuidedTourAutomatedNarration
        tourId="11111111-1111-4111-8111-111111111111"
        stopId="C-3"
        title="C-3"
        script={script}
        saved={saved}
        active={active}
        onFinishEditing={() => setSaved(true)}
        onScriptChange={(next) => {
          setScript(next);
          setSaved(false);
        }}
        onComplete={async () => {
          setCompleted((value) => value + 1);
        }}
      />
    </main>
  );
}

export function mountGuidedTourGenerationHarness() {
  createRoot(document.getElementById("root")!).render(<Harness />);
}

function ApprovalHarness() {
  const tourId = "11111111-1111-4111-8111-111111111111";
  const [refreshKey, setRefreshKey] = useState("");
  const [script, setScript] = useState("Welcome to C-3.");
  return (
    <main>
      <label>
        Saved description
        <input
          value={script}
          onChange={(event) => setScript(event.target.value)}
        />
      </label>
      <button
        onClick={async () => {
          const assets = await listGuidedTourMedia(tourId);
          setRefreshKey(
            assets
              .map((asset) => asset.id)
              .sort()
              .join(":"),
          );
        }}
      >
        Simulate completed generation
      </button>
      <NarrationApprovalPanel
        tourId={tourId}
        refreshKey={refreshKey}
        buildingId="building"
        stopId="C-3"
        title="C-3"
        scripts={{ "en-US": script }}
        onAssetsChange={(assets) =>
          setRefreshKey(
            assets
              .map((asset) => asset.id)
              .sort()
              .join(":"),
          )
        }
      />
    </main>
  );
}

export function mountGuidedTourApprovalHarness() {
  createRoot(document.getElementById("root")!).render(<ApprovalHarness />);
}
