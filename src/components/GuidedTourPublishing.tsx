import { useEffect, useState } from "react";
import { client, message } from "../lib/client";
import { verifyGuidedTourModel } from "../lib/guided-tour-media";
import { loadPublishedGuidedTour } from "../lib/published-guided-tour";
import {
  guidedTourPublicationVariants,
  requireValidatedPublicationVariants,
  type PublicationVariant,
} from "../lib/guided-tour-publication-variants";
import type {
  GuidedTourPublicationBlocker,
  GuidedTourSnapshot,
  GuidedTourValidation,
} from "../lib/guided-tour-rpc";

type Version = {
  id?: string;
  version_id?: string;
  version_number: number;
  published_at?: string;
  status?: string;
  is_current?: boolean;
  revoked_at?: string | null;
  revoked_reason?: string | null;
  variants?: PublicationVariant[];
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  return data as T;
}

export function GuidedTourPublishing({
  tourId,
  scanId,
  modelId,
  revision,
  publishedVersionId,
  dirty = false,
  initialOpen = false,
  onSave,
  onRefresh,
  onFix,
}: {
  tourId: string | null;
  scanId: string;
  modelId: string;
  revision: number;
  publishedVersionId?: string | null;
  dirty?: boolean;
  initialOpen?: boolean;
  onSave: () => Promise<number | null>;
  onRefresh: () => Promise<unknown>;
  onFix: (blocker: GuidedTourPublicationBlocker) => void;
}) {
  const [open, setOpen] = useState(initialOpen);
  useEffect(() => {
    if (initialOpen) setOpen(true);
  }, [initialOpen]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [validation, setValidation] = useState<GuidedTourValidation | null>(
    null,
  );
  const [validatedVariants, setValidatedVariants] = useState<
    PublicationVariant[]
  >([]);
  const [confirmed, setConfirmed] = useState(false);
  const [history, setHistory] = useState<Version[]>([]);
  useEffect(() => {
    setValidation(null);
    setValidatedVariants([]);
    setConfirmed(false);
  }, [revision, tourId]);
  useEffect(() => {
    if (dirty) {
      setValidation(null);
      setValidatedVariants([]);
      setConfirmed(false);
    }
  }, [dirty]);
  async function loadHistory() {
    if (!tourId) return [];
    const result = await rpc<Version[] | { versions: Version[] }>(
      "guided_tour_history",
      { p_tour_id: tourId },
    );
    const versions = Array.isArray(result) ? result : result.versions || [];
    setHistory(versions);
    return versions;
  }
  async function check() {
    setOpen(true);
    setBusy(true);
    setError("");
    setNotice("");
    setValidation(null);
    setValidatedVariants([]);
    setConfirmed(false);
    try {
      if (!tourId)
        throw new Error("Create or import a shared tour before publishing.");
      const savedRevision = await onSave();
      if (savedRevision === null) return;
      const snapshot = await rpc<GuidedTourSnapshot>("guided_tour_get_draft", {
        p_scan_id: scanId,
        p_model_id: modelId,
        p_tour_id: tourId,
      });
      if (!snapshot.document || snapshot.revision !== savedRevision)
        throw new Error(
          "The saved tour changed. Refresh and check publication again.",
        );
      const versions = await loadHistory();
      const current = versions.find(
        (version) =>
          version.is_current ||
          version.version_id === publishedVersionId ||
          version.id === publishedVersionId,
      );
      const variants = guidedTourPublicationVariants(
        snapshot.document,
        current?.variants,
      );
      const result = await rpc<GuidedTourValidation>("guided_tour_validate", {
        p_tour_id: tourId,
        p_expected_revision: savedRevision,
        p_variants: variants,
        p_phased: true,
      });
      requireValidatedPublicationVariants(
        variants,
        result.validated_variant_count,
      );
      setValidation(result);
      setValidatedVariants(variants);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (
      !tourId ||
      !validation?.ready ||
      !confirmed ||
      !validatedVariants.length
    )
      return;
    setBusy(true);
    setError("");
    try {
      const savedRevision = await onSave();
      if (savedRevision !== validation.revision) {
        setValidation(null);
        setConfirmed(false);
        setError(
          "The shared draft changed. Check the current publication readiness before confirming again.",
        );
        return;
      }
      const result = await rpc<{
        status: string;
        blockers?: GuidedTourPublicationBlocker[];
        version_id?: string;
        version_number?: number;
      }>("guided_tour_publish", {
        p_tour_id: tourId,
        p_expected_revision: validation.revision,
        p_variants: validatedVariants,
        p_phased: true,
      });
      if (result.status !== "published") {
        setValidation({
          ...validation,
          ready: false,
          blockers: result.blockers || [
            {
              code: result.status,
              message:
                "The draft changed or a publication requirement failed. Validate the current revision again.",
            },
          ],
        });
        return;
      }
      let publicConfirmed = false;
      try {
        const published = result.version_id
          ? await loadPublishedGuidedTour(
              scanId,
              modelId,
              result.version_id,
              tourId,
            )
          : null;
        publicConfirmed = Boolean(
          published &&
          validatedVariants.every((variant) =>
            published.variants.some(
              (item) =>
                item.language === variant.language &&
                item.voice === variant.voice,
            ),
          ),
        );
      } catch {
        // The RPC may have committed even when the public read fails.
      }
      await onRefresh();
      if (!publicConfirmed) {
        setError(
          "The server saved a published version, but the visitor endpoint did not confirm it. Check Publication & history before sharing this tour.",
        );
        await loadHistory();
        return;
      }
      setNotice(
        `Published version ${result.version_number || ""}. Visitors use this approved snapshot.`,
      );
      setValidation(null);
      setValidatedVariants([]);
      setConfirmed(false);
      await loadHistory();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function unpublish() {
    if (
      !tourId ||
      !window.confirm(
        "Unpublish this guided tour? The draft and approved version history will be retained.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const result = await rpc<{ status: string }>("guided_tour_unpublish", {
        p_tour_id: tourId,
        p_expected_revision: revision,
      });
      if (result.status !== "unpublished")
        throw new Error(
          "The tour changed before unpublishing. Refresh the shared revision and try again.",
        );
      setNotice(
        "Tour unpublished. Independent Matterport exploration is still available.",
      );
      await onRefresh();
      await loadHistory();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function rollback(version: Version) {
    if (
      !tourId ||
      !window.confirm(
        `Restore published version ${version.version_number}? Current public visibility and media approval will be checked again.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const result = await rpc<{
        status?: string;
        blockers?: GuidedTourPublicationBlocker[];
      }>("guided_tour_rollback", {
        p_tour_id: tourId,
        p_version_id: version.version_id || version.id,
        p_expected_revision: revision,
      });
      if (result.blockers?.length) {
        setValidation({ ready: false, revision, blockers: result.blockers });
        return;
      }
      if (result.status !== "rolled_back")
        throw new Error(
          "Rollback was not confirmed. Refresh the server revision and validate again.",
        );
      setNotice(`Restored published version ${version.version_number}.`);
      await onRefresh();
      await loadHistory();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function verifyModel() {
    if (!tourId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const receipt = await verifyGuidedTourModel(scanId, modelId);
      setNotice(
        `Server verified ${receipt.count} Matterport panoramas for model ${receipt.modelId} at ${new Date(receipt.verifiedAt).toLocaleString()}. Check publication readiness again.`,
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(version: Version) {
    if (!tourId) return;
    const reason = window.prompt(
      `Revoke version ${version.version_number} and stop its playback, including active sessions? Enter the reason:`,
    );
    if (!reason?.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await rpc<{ status: string }>(
        "guided_tour_revoke_version",
        {
          p_tour_id: tourId,
          p_version_id: version.version_id || version.id,
          p_reason: reason.trim().slice(0, 500),
        },
      );
      if (result.status !== "revoked")
        throw new Error(
          "Revocation was not confirmed. Refresh the tour and try again.",
        );
      setNotice(`Version ${version.version_number} was revoked.`);
      await onRefresh();
      await loadHistory();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="guided-tour-publishing"
      aria-label="Shared tour publication"
    >
      <div className="narrated-manager-actions">
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => void check()}
        >
          Check readiness to publish
        </button>
        <button
          type="button"
          className="button secondary"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            if (!open) void loadHistory().catch((e) => setError(message(e)));
          }}
        >
          Publication & history
        </button>
        {publishedVersionId && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => void unpublish()}
          >
            Unpublish
          </button>
        )}
      </div>
      {open && (
        <div className="guided-tour-publishing-details">
          <h3>Publishing readiness</h3>
          <p role="status">
            {publishedVersionId
              ? "A version has been published. Draft changes stay private until you publish a new version."
              : "This tour is still a draft. Check the saved descriptions, locations and camera movements, then confirm publication below."}
          </p>
          <p>
            Publication validates the saved server revision and creates an
            immutable version. Draft edits remain separate. Browser speech uses
            saved{" "}
            {validatedVariants.length > 1
              ? "descriptions"
              : "English descriptions"}
            . Recorded playback requires approved recordings.
          </p>
          <p>
            {validatedVariants.length > 1
              ? "Enabled narration options: Seven languages · Female."
              : "Enabled narration option: English (United States) · Female."}
          </p>
          <button
            type="button"
            className="button secondary"
            disabled={busy || !tourId}
            onClick={() => void verifyModel()}
          >
            Verify saved model panoramas
          </button>
          {validation && (
            <>
              <p role="status">
                {validation.ready
                  ? `Revision ${validation.revision} is ready for the selected publication requirements.`
                  : `Revision ${validation.revision}: ${validation.blockers.length} issue${validation.blockers.length === 1 ? "" : "s"} to resolve.`}
              </p>
              {validation.counts && (
                <pre className="guided-tour-validation-counts">
                  {Object.entries(validation.counts as Record<string, unknown>)
                    .map(
                      ([name, value]) =>
                        `${name.replaceAll("_", " ")}: ${String(value)}`,
                    )
                    .join(" · ")}
                </pre>
              )}
              <ul>
                {validation.blockers.map((blocker, index) => (
                  <li key={index}>
                    <span>
                      {blocker.stop_id ? `${blocker.stop_id} · ` : ""}
                      {blocker.language
                        ? `${blocker.language} ${blocker.voice || ""} · `
                        : ""}
                      {blocker.message}
                    </span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => onFix(blocker)}
                    >
                      Fix issue
                    </button>
                  </li>
                ))}
              </ul>
              {validation.ready && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />{" "}
                    I reviewed this revision and approve making this tour the
                    public tour for this scan using its selected playback mode.
                  </label>
                  <button
                    type="button"
                    className="button primary"
                    disabled={!confirmed || busy || dirty}
                    onClick={() => void publish()}
                  >
                    Confirm publication
                  </button>
                </>
              )}
            </>
          )}
          {history.length > 0 && (
            <>
              <h4>Published versions</h4>
              <ul>
                {history.map((version) => (
                  <li key={version.version_id || version.id}>
                    <span>
                      Version {version.version_number} ·{" "}
                      {version.published_at
                        ? new Date(version.published_at).toLocaleString()
                        : version.status || "approved"}
                      {version.is_current ? " · current public version" : ""}
                      {version.revoked_at
                        ? ` · revoked: ${version.revoked_reason || "content withdrawn"}`
                        : ""}
                    </span>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy || Boolean(version.revoked_at)}
                      onClick={() => void rollback(version)}
                    >
                      Restore published version {version.version_number}
                    </button>
                    {!version.revoked_at && (
                      <button
                        type="button"
                        className="button secondary"
                        disabled={busy}
                        onClick={() => void revoke(version)}
                      >
                        Revoke version {version.version_number}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
