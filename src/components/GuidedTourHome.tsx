import { useState } from "react";
import {
  Archive,
  Copy,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
} from "lucide-react";
import type { GuidedTourSummary } from "../lib/guided-tour-rpc";
import "./GuidedTourHome.css";

type Props = {
  tours: GuidedTourSummary[];
  status: string;
  serviceUnavailable: boolean;
  buildingName: string;
  onRefresh: () => void;
  onCreate: (name: string, description: string) => Promise<void>;
  onEdit: (id: string) => void;
  onPreview: (id: string) => void;
  onDuplicate: (id: string) => Promise<void>;
  onPublish: (id: string) => void;
  onUnpublish: (id: string) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
  onRecovery: () => void;
};

const languageLabels: Record<string, string> = {
  "en-US": "English",
  "es-US": "Spanish",
  "fr-FR": "French",
  ar: "Arabic",
  "zh-CN": "Chinese",
  "ja-JP": "Japanese",
  "pt-BR": "Portuguese",
};

export function GuidedTourHome({
  tours,
  status,
  serviceUnavailable,
  buildingName,
  onRefresh,
  onCreate,
  onEdit,
  onPreview,
  onDuplicate,
  onPublish,
  onUnpublish,
  onArchive,
  onRecovery,
}: Props) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const active = tours.filter((tour) => !tour.archived);
  const archived = tours.filter((tour) => tour.archived);

  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setNotice("");
    try {
      await onCreate(name.trim(), description.trim());
      setCreating(false);
      setName("");
      setDescription("");
    } catch (error) {
      setNotice(
        error && typeof error === "object" && "message" in error &&
          typeof error.message === "string" && error.message
          ? error.message
          : "The tour was not confirmed by the server. Refresh All tours before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch {
      setNotice(
        "The server did not confirm that change. Please refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function card(tour: GuidedTourSummary) {
    const published = Boolean(tour.published_version_id);
    const count = tour.stop_count || 0;
    const ready = tour.ready_stop_count || 0;
    const languages = (tour.script_languages || []).map(
      (code) => languageLabels[code] || code,
    );
    return (
      <article className="guided-tour-home-card" key={tour.id}>
        <div className="guided-tour-home-card-head">
          <div>
            <span
              className={
                "guided-tour-home-badge " + (published ? "published" : "draft")
              }
            >
              {tour.archived ? "Archived" : published ? "Published" : "Draft"}
            </span>
            <h3>{tour.title}</h3>
            {tour.description && <p>{tour.description}</p>}
          </div>
          {tour.is_default && (
            <span className="guided-tour-home-default">Default</span>
          )}
        </div>
        <div className="guided-tour-home-facts">
          <span>
            <strong>{count}</strong> {count === 1 ? "stop" : "stops"}
          </span>
          <span>
            <strong>
              {ready}/{count}
            </strong>{" "}
            locations ready
          </span>
          <span>
            <strong>
              {languages.length ? languages.join(", ") : "Pending"}
            </strong>{" "}
            script languages
          </span>
          <span>
            <strong>Duration pending</strong> until audio is approved
          </span>
        </div>
        <p className="guided-tour-home-updated">
          {tour.updated_at
            ? `Updated ${new Date(tour.updated_at).toLocaleString()}`
            : "Not yet updated"}
        </p>
        {!tour.archived && (
          <div className="guided-tour-home-card-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => onEdit(tour.id)}
            >
              <Pencil size={15} /> Edit
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => onPreview(tour.id)}
            >
              <Play size={15} /> Preview
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void run(() => onDuplicate(tour.id))}
            >
              <Copy size={15} /> Duplicate
            </button>
            {published ? (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => void run(() => onUnpublish(tour.id))}
              >
                Unpublish
              </button>
            ) : (
              <button
                type="button"
                className="button secondary"
                onClick={() => onPublish(tour.id)}
              >
                <Radio size={15} /> Publish
              </button>
            )}
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void run(() => onArchive(tour.id))}
            >
              <Archive size={15} /> Archive
            </button>
          </div>
        )}
        {tour.archived && (
          <button
            type="button"
            className="button secondary"
            onClick={() => onEdit(tour.id)}
          >
            Open archive
          </button>
        )}
      </article>
    );
  }

  return (
    <section className="guided-tour-home" aria-label="Guided tour management">
      <header className="guided-tour-home-header">
        <div>
          <span className="guided-tour-home-eyebrow">Tour management</span>
          <h2>Guided Tours</h2>
          <p>Create and manage tours for {buildingName}.</p>
        </div>
        <div className="guided-tour-home-header-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onRefresh}
            disabled={status === "loading" || busy}
          >
            <RefreshCw size={16} /> Refresh
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => setCreating(true)}
            disabled={status === "loading" || serviceUnavailable || busy}
          >
            <Plus size={17} /> Create Guided Tour
          </button>
        </div>
      </header>
      {serviceUnavailable || status === "error" ? (
        <div className="guided-tour-home-alert" role="alert">
          <h3>Guided Tours cannot connect to the shared database</h3>
          <p>
            The tour list is unavailable. Retry the connection after the Guided
            Tour server update is installed.
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={onRefresh}
          >
            Retry connection
          </button>
        </div>
      ) : null}
      {creating && (
        <form
          className="guided-tour-home-create"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <div>
            <h3>New guided tour</h3>
            <p>
              Start with an empty tour. Add your own stops after it is saved.
            </p>
          </div>
          <label>
            Tour name{" "}
            <input
              autoFocus
              required
              maxLength={160}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="ConnectLabs — Complete Experience"
            />
          </label>
          <label>
            Description{" "}
            <textarea
              maxLength={2000}
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional introduction for visitors"
            />
          </label>
          <p className="guided-tour-home-scope">
            Building: {buildingName}. You can select each stop's floor in the
            builder.
          </p>
          <div className="guided-tour-home-header-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => setCreating(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={busy || !name.trim()}
            >
              {busy ? "Creating…" : "Create tour"}
            </button>
          </div>
        </form>
      )}
      {notice && (
        <p role="alert" className="guided-tour-home-alert">
          {notice}
        </p>
      )}
      {status !== "loading" &&
        status !== "error" &&
        !serviceUnavailable &&
        !active.length &&
        !creating && (
          <div className="guided-tour-home-empty">
            <div className="guided-tour-home-empty-icon">
              <Plus size={26} />
            </div>
            <h3>Create your first guided tour.</h3>
            <p>
              Give it a name, then add spaces, equipment or custom points from
              this Matterport scan.
            </p>
            <button
              type="button"
              className="button primary"
              onClick={() => setCreating(true)}
            >
              <Plus size={16} /> Create Guided Tour
            </button>
          </div>
        )}
      {status === "loading" && (
        <p className="guided-tour-home-loading" role="status">
          Loading tours from Supabase…
        </p>
      )}
      {active.length > 0 && (
        <div className="guided-tour-home-cards">{active.map(card)}</div>
      )}
      {archived.length > 0 && (
        <details className="guided-tour-home-archived">
          <summary>Archived tours ({archived.length})</summary>
          <div className="guided-tour-home-cards">{archived.map(card)}</div>
        </details>
      )}
      <button
        type="button"
        className="guided-tour-home-recovery"
        onClick={onRecovery}
      >
        Backup &amp; recovery
      </button>
    </section>
  );
}
