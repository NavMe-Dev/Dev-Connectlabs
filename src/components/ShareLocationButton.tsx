import { Copy, Share2, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t, useTranslation } from "../i18n";
import "./ShareLocationButton.css";

async function copyLocation(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    // Older browsers may only allow legacy copy during the click gesture.
    const previousFocus = document.activeElement;
    const input = document.createElement("textarea");
    input.value = url;
    input.readOnly = true;
    input.style.cssText =
      "position:fixed;inset:0;opacity:0;pointer-events:none";
    document.body.append(input);
    try {
      input.focus({ preventScroll: true });
      input.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      input.remove();
      if (previousFocus instanceof HTMLElement)
        previousFocus.focus({ preventScroll: true });
    }
  }
}

export function ShareLocationButton({
  label,
  url,
  disabled = false,
  className = "",
}: {
  label: string;
  url: string;
  disabled?: boolean;
  className?: string;
}) {
  useTranslation();
  const [copied, setCopied] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [panelHost, setPanelHost] = useState<HTMLElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => {
    if (node)
      setPanelHost(
        node.closest<HTMLElement>(
          ".experience-detail-actions, .equipment-info-tools",
        ),
      );
  }, []);
  const panelId = useId();
  const operation = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    operation.current++;
    setOpen(false);
    setCopied(null);
    setCopying(false);
    return () => {
      operation.current++;
    };
  }, [url]);
  function copy() {
    const request = ++operation.current;
    setOpen(true);
    setCopied(null);
    setCopying(true);
    void copyLocation(url).then((result) => {
      if (operation.current !== request) return;
      setCopied(result);
      setCopying(false);
    });
  }
  function close() {
    operation.current++;
    setOpen(false);
    setCopied(null);
    setCopying(false);
    trigger.current?.focus({ preventScroll: true });
  }
  const panel = open && (
    <div
      id={panelId}
      className="share-location-panel"
      role="region"
      aria-label={`${t("Share this location")} · ${label}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="share-location-panel-heading">
        <strong>
          <bdi>{label}</bdi>
        </strong>
        <button
          type="button"
          className="share-location-close"
          aria-label={t("Close")}
          onClick={close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <label className="share-location-link">
        <span>{t("Location link")}</span>
        <input
          aria-label={t("Location link")}
          value={url}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <div className="share-location-actions">
        <button
          type="button"
          className="button secondary"
          disabled={disabled}
          aria-busy={copying}
          onClick={() => {
            if (!copying) copy();
          }}
        >
          <Copy size={16} aria-hidden="true" />
          {t("Copy link")}
        </button>
        <a
          className="button secondary"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("View space")}
        </a>
      </div>
      {copied !== null && (
        <p className="share-location-feedback" role="status">
          {t(copied ? "Location link copied." : "Copy this location link:")}
        </p>
      )}
    </div>
  );
  return (
    <div ref={attach} className={`share-location ${className}`.trim()}>
      <button
        ref={trigger}
        type="button"
        className="button secondary share-location-trigger"
        aria-label={t("Share location")}
        title={`${t("Share this location")} · ${label}`}
        disabled={disabled || !url}
        aria-busy={copying}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!copying) copy();
        }}
      >
        <Share2 size={16} aria-hidden="true" />
        {t("Share location")}
        <Copy size={16} aria-hidden="true" />
      </button>
      {panelHost ? createPortal(panel, panelHost) : panel}
    </div>
  );
}
