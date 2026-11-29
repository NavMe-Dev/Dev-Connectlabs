import { useState } from "react";
import { createRoot } from "react-dom/client";
import { NarrationApprovalPanel } from "../../src/components/NarrationApprovalPanel";
import { GuidedTourPublishing } from "../../src/components/GuidedTourPublishing";
import type { TourTrack } from "../../src/lib/narrated-tour";

export function mountEnglishReleaseReviewHarness(data: {
  tourId: string;
  buildingId: string;
  scanId: string;
  modelId: string;
  revision: number;
  stops: { id: string; title: string; track: TourTrack }[];
}) {
  function Harness() {
    const [index, setIndex] = useState(0);
    const [refresh, setRefresh] = useState("");
    const stop = data.stops[index];
    return (
      <main style={{ maxWidth: 720, margin: "auto", padding: 16 }}>
        <p>
          Isolated owner-interface test. Approvals and publication in this
          harness have no production effect.
        </p>
        <label>
          Review stop
          <select
            value={index}
            onChange={(event) => setIndex(Number(event.target.value))}
          >
            {data.stops.map((stop, index) => (
              <option key={stop.id} value={index}>
                {stop.title}
              </option>
            ))}
          </select>
        </label>
        <NarrationApprovalPanel
          tourId={data.tourId}
          buildingId={data.buildingId}
          stopId={stop.id}
          title={stop.title}
          tracks={{ "en-US": stop.track }}
          scripts={{ "en-US": stop.track.narration }}
          refreshKey={refresh}
          onAssetsChange={(assets) =>
            setRefresh(
              assets
                .map((asset) => `${asset.id}:${asset.approval_status}`)
                .join("|"),
            )
          }
        />
        <GuidedTourPublishing
          tourId={data.tourId}
          scanId={data.scanId}
          modelId={data.modelId}
          revision={data.revision}
          initialOpen
          onSave={async () => data.revision}
          onRefresh={async () => {}}
          onFix={() => {}}
        />
      </main>
    );
  }
  createRoot(document.getElementById("root")!).render(<Harness />);
}
