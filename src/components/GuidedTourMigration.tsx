import { useEffect, useRef, useState } from "react";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import { parseGuidedTourDraftExport } from "../lib/guided-tour-draft";
import { orderedDraftTourStops } from "../lib/draft-tour-content";
import { materializeGuidedTourDraft } from "../lib/guided-tour-readiness";
import {
  guidedTourSha256,
  type GuidedTourServerDocument,
} from "../lib/guided-tour-rpc";

export function downloadTourText(text: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function GuidedTourMigration({
  data,
  scan,
  legacyExport,
  serverDocument,
  revision,
  onImport,
}: {
  data: Data;
  scan: Row;
  legacyExport: string | null;
  serverDocument: GuidedTourServerDocument | null;
  revision: number;
  onImport: (
    source: string,
    document: GuidedTourServerDocument,
  ) => Promise<boolean>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [candidate, setCandidate] = useState<{
    raw: string;
    checksum: string;
    document: GuidedTourServerDocument;
    name: string;
  } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [expanded, setExpanded] = useState(!serverDocument);
  useEffect(() => setConfirmed(false), [revision]);
  async function prepare(raw: string, name: string) {
    setBusy(true);
    setError("");
    setSuccess("");
    setConfirmed(false);
    try {
      if (new TextEncoder().encode(raw).length > 5_000_000)
        throw new Error("The draft exceeds the 5 MB import limit.");
      const draft = parseGuidedTourDraftExport(
        raw,
        String(scan.id),
        String(scan.model_id),
      );
      const document = materializeGuidedTourDraft(data, scan, draft);
      setCandidate({
        raw,
        checksum: await guidedTourSha256(raw),
        document,
        name,
      });
      setExpanded(true);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The draft export could not be validated.",
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function importDraft() {
    if (!candidate || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const saved = await onImport(candidate.raw, candidate.document);
      if (saved) {
        setSuccess(
          "Import verified against the saved server revision. The source export and browser backup have been retained.",
        );
        setCandidate(null);
        setConfirmed(false);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Import failed. The original backup is retained.",
      );
    } finally {
      setBusy(false);
    }
  }
  const source = candidate?.document;
  const summary = (document: GuidedTourServerDocument | null) => {
    if (!document) return { active: 0, deleted: 0, reviewed: 0, translated: 0 };
    return {
      active: document.resolved_stops.length,
      deleted: Object.keys(document.draft.deletedStops || {}).length,
      reviewed: document.resolved_stops.filter(
        (stop) => stop.locationStatus === "verified",
      ).length,
      translated: document.resolved_stops.filter(
        (stop) => Object.keys(stop.tracks).length === 7,
      ).length,
    };
  };
  const imported = summary(source || null),
    shared = summary(serverDocument);
  return (
    <section
      className="guided-tour-migration"
      aria-label="Tour draft migration"
    >
      <button
        type="button"
        className="button secondary"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {serverDocument
          ? "Import / browser recovery"
          : "Import an existing tour draft"}
      </button>
      {expanded && (
        <>
          <p>
            {serverDocument
              ? `Shared server revision ${revision} is authoritative. An import requires comparison and explicit confirmation.`
              : "No shared draft is loaded. Import the configured browser’s export or explicitly create an empty tour. A reference template is never uploaded automatically."}
          </p>
          <div className="narrated-manager-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              Choose exported JSON draft
            </button>
            {legacyExport && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void prepare(legacyExport, "Previous draft in this browser")
                  }
                >
                  Compare this browser’s previous draft
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    downloadTourText(
                      legacyExport,
                      `connectlabs-browser-backup-${scan.id}.json`,
                    )
                  }
                >
                  Export previous browser draft
                </button>
              </>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            aria-label="Choose authoritative guided tour export"
            className="narrated-manager-file-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file)
                void file
                  .text()
                  .then((raw) => prepare(raw, file.name))
                  .catch(() => setError("The export file could not be read."));
            }}
          />
          {candidate && (
            <div className="guided-tour-migration-preview">
              <h4>Migration preview · {candidate.name}</h4>
              <table>
                <thead>
                  <tr>
                    <th>Configuration</th>
                    <th>Selected export</th>
                    <th>Shared server draft</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>Active stops</th>
                    <td>{imported.active}</td>
                    <td>{shared.active}</td>
                  </tr>
                  <tr>
                    <th>Deleted stops</th>
                    <td>{imported.deleted}</td>
                    <td>{shared.deleted}</td>
                  </tr>
                  <tr>
                    <th>Locations ready</th>
                    <td>{imported.reviewed}</td>
                    <td>{shared.reviewed}</td>
                  </tr>
                  <tr>
                    <th>Seven-language scripts</th>
                    <td>{imported.translated}</td>
                    <td>{shared.translated}</td>
                  </tr>
                </tbody>
              </table>
              <p className="guided-tour-checksum">
                Source SHA-256: <code>{candidate.checksum}</code>
              </p>
              <p>
                Camera poses, camera sequences, scripts, translations, audio
                references, reviews and deletion metadata are retained. Local
                audio references still need permanent upload and approval.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />{" "}
                I confirm that this is the authoritative export and approve
                importing these counts
                {serverDocument
                  ? ` over shared revision ${revision}`
                  : " into a new shared tour"}
                .
              </label>
              <div className="narrated-manager-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    downloadTourText(
                      candidate.raw,
                      `connectlabs-authoritative-source-${scan.id}.json`,
                    )
                  }
                >
                  Download unchanged source backup
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={busy || !confirmed}
                  onClick={() => void importDraft()}
                >
                  {busy
                    ? "Verifying server import…"
                    : "Import confirmed draft to server"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {success && <p role="status">{success}</p>}
    </section>
  );
}
