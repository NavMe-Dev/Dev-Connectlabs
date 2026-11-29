import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { GuidedTourDraft } from "../lib/guided-tour-draft";

export function GuidedTourDeletedBin({
  draft,
  disabled,
  onBack,
  onRestoreStop,
  onRestoreTour,
  onPermanentlyDeleteStop,
  onPermanentlyDeleteTour,
}: {
  draft: GuidedTourDraft;
  disabled: boolean;
  onBack: () => void;
  onRestoreStop: (id: string) => boolean | Promise<boolean>;
  onRestoreTour: () => boolean | Promise<boolean>;
  onPermanentlyDeleteStop: (id: string) => boolean | Promise<boolean>;
  onPermanentlyDeleteTour: () => boolean | Promise<boolean>;
}) {
  const [pending, setPending] = useState<
    { kind: "tour" } | { kind: "stop"; id: string } | null
  >(null);
  const stops = Object.entries(draft.deletedStops ?? {});
  const hasTour = draft.tourState === "deleted";
  const pendingTitle =
    pending?.kind === "tour"
      ? "Connect Labs tour"
      : pending?.kind === "stop"
        ? draft.deletedStops?.[pending.id]?.edit?.titles?.["en-US"] ||
          draft.deletedStops?.[pending.id]?.stop.title
        : "";

  async function confirmPermanentDelete() {
    if (!pending) return;
    const saved =
      pending.kind === "tour"
        ? await onPermanentlyDeleteTour()
        : await onPermanentlyDeleteStop(pending.id);
    if (saved) setPending(null);
  }

  return (
    <section
      id="guided-tour-deleted-bin"
      className="narrated-manager-bin"
      aria-label="Deleted bin"
    >
      <div className="narrated-manager-bin-head">
        <div>
          <h3>Deleted bin</h3>
          <p>
            Restore a tour or stop, or delete it permanently. Changes are saved
            to the shared server draft after confirmation.
          </p>
        </div>
        <button type="button" className="button secondary" onClick={onBack}>
          Back to tour
        </button>
      </div>
      {pending && (
        <div className="narrated-manager-delete-confirm" role="alert">
          <p>
            Permanently delete “{pendingTitle}”
            {pending.kind === "tour" ? " and all its stops" : ""}? This cannot
            be undone from the Deleted bin.
          </p>
          <div>
            <button
              type="button"
              className="button secondary"
              disabled={disabled}
              onClick={() => setPending(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button secondary narrated-manager-delete"
              disabled={disabled}
              onClick={confirmPermanentDelete}
            >
              <Trash2 size={16} /> Delete permanently
            </button>
          </div>
        </div>
      )}
      {!hasTour && !stops.length ? (
        <div className="narrated-manager-empty">
          <Trash2 size={28} aria-hidden="true" />
          <h4>The Deleted bin is empty</h4>
          <p>Deleted tours and stops will appear here.</p>
        </div>
      ) : (
        <ul
          className="narrated-manager-bin-items"
          aria-label="Deleted tours and stops"
        >
          {hasTour && (
            <li>
              <div className="narrated-manager-bin-copy">
                <strong>Connect Labs tour</strong>
                <span>
                  Entire draft, including its stops, narration and viewpoints
                </span>
              </div>
              <div className="narrated-manager-bin-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={disabled}
                  onClick={onRestoreTour}
                >
                  <RotateCcw size={16} /> Restore tour
                </button>
                <button
                  type="button"
                  className="button secondary narrated-manager-delete"
                  disabled={disabled}
                  onClick={() => setPending({ kind: "tour" })}
                >
                  <Trash2 size={16} /> Permanently delete tour
                </button>
              </div>
            </li>
          )}
          {stops.map(([id, entry]) => {
            const title = entry.edit?.titles?.["en-US"] || entry.stop.title;
            return (
              <li key={id}>
                <div className="narrated-manager-bin-copy">
                  <strong>{title}</strong>
                  <span>Tour stop · original position {entry.index + 1}</span>
                </div>
                <div className="narrated-manager-bin-actions">
                  <button
                    type="button"
                    className="button secondary"
                    aria-label={`Restore ${title}`}
                    disabled={disabled || hasTour}
                    title={
                      hasTour
                        ? "Restore the tour before restoring its stops."
                        : undefined
                    }
                    onClick={async () => {
                      if (await onRestoreStop(id)) setPending(null);
                    }}
                  >
                    <RotateCcw size={16} /> Restore
                  </button>
                  <button
                    type="button"
                    className="button secondary narrated-manager-delete"
                    aria-label={`Permanently delete ${title}`}
                    disabled={disabled}
                    onClick={() => setPending({ kind: "stop", id })}
                  >
                    <Trash2 size={16} /> Delete permanently
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
