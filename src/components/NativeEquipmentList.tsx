import { useEffect, useState } from "react";
import { Pencil, Wrench } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { filterNativeEquipment } from "../lib/equipment";
import { client } from "../lib/client";
import type { Row } from "../lib/types";
import "./NativeEquipmentList.css";

function httpsLink(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function appMedia(item: Row) {
  const media =
    item.media && typeof item.media === "object" && !Array.isArray(item.media)
      ? (item.media as Record<string, unknown>)
      : {};
  return media.connectlabs &&
    typeof media.connectlabs === "object" &&
    !Array.isArray(media.connectlabs)
    ? (media.connectlabs as Record<string, unknown>)
    : {};
}

export function appAttachmentLinks(item: Row) {
  const links = appMedia(item).attachmentLinks;
  return Array.isArray(links)
    ? [...new Set(links.map(httpsLink).filter((url): url is string => !!url))]
    : [];
}

export function EquipmentPrivatePhoto({
  path,
  item,
}: {
  path: string;
  item: Row;
}) {
  useTranslation();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let current = true;
    setUrl("");
    // Existing uploadImage stores owner media within its building path. Access
    // still uses the authenticated storage policy and short-lived signed URLs.
    if (
      !item.building_id ||
      !path.startsWith(`${String(item.building_id)}/`) ||
      path.includes("..")
    )
      return;
    void client()
      .storage.from("spatial-images")
      .createSignedUrl(path, 300)
      .then(
        ({ data }) => {
          if (current) setUrl(httpsLink(data?.signedUrl) || "");
        },
        () => {
          // Unavailable owner media must not interrupt equipment details.
        },
      );
    return () => {
      current = false;
    };
  }, [path, item.building_id]);
  return url ? (
    <img
      className="native-equipment-photo"
      src={url}
      alt={`${t("Equipment photo")}: ${t(String(item.name || ""))}`}
      loading="lazy"
      onError={() => setUrl("")}
    />
  ) : null;
}

export function equipmentMediaLinks(item: Row) {
  const media =
    item.media && typeof item.media === "object"
      ? (item.media as Record<string, unknown>)
      : {};
  const source =
    item.source_metadata && typeof item.source_metadata === "object"
      ? (item.source_metadata as Record<string, unknown>)
      : {};
  return [
    ...new Set(
      [item.mediaUrl, media.url, media.src, media.mediaUrl, source.mediaUrl]
        .map(httpsLink)
        .filter((url): url is string => Boolean(url)),
    ),
  ];
}

export function NativeEquipmentList({
  items,
  query,
  onSelect,
  selectedId,
  admin = false,
  compact = false,
  onEdit,
}: {
  items: Row[];
  query: string;
  onSelect: (item: Row) => void;
  selectedId?: string;
  admin?: boolean;
  compact?: boolean;
  onAdd?: () => void;
  onEdit?: (item: Row) => void;
  onImport?: () => void;
}) {
  useTranslation();
  const [localSelectedId, setSelectedId] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const activeId = selectedId === undefined ? localSelectedId : selectedId;
  useEffect(() => {
    if (selectedId)
      setExpanded((previous) => new Set(previous).add(selectedId));
  }, [selectedId]);
  const matches = filterNativeEquipment(items, query);
  return (
    <section
      className={`native-equipment-list${compact ? " native-equipment-compact" : ""}`}
      aria-label={t("Equipment")}
    >
      {!matches.length && (
        <p className="native-equipment-empty">{t("No equipment found")}</p>
      )}
      {matches.map((item) => (
        <article
          key={item.id}
          className="native-equipment-item"
          data-equipment-id={item.id}
          data-equipment-tag-id={item.matterport_tag_id}
        >
          <button
            type="button"
            className="native-equipment-select"
            aria-pressed={activeId === item.id}
            onClick={() => {
              setSelectedId(item.id);
              setExpanded((previous) => new Set(previous).add(item.id));
              onSelect(item);
            }}
          >
            <Wrench
              className="native-equipment-icon"
              size={17}
              aria-hidden="true"
            />
            <span>
              <strong>{t(String(item.name))}</strong>
              {Boolean(item.description) && (
                <small className="native-equipment-preview">
                  {t(String(item.description))}
                </small>
              )}
              {Boolean(item.model) && (
                <small>
                  {t("Model")}: {String(item.model)}
                </small>
              )}
              {Boolean(item.location_label || item.room_number) ? (
                <small>
                  {t("Location")}:{" "}
                  <bdi>{String(item.location_label || item.room_number)}</bdi>
                </small>
              ) : (
                <small>{t("Location not recorded")}</small>
              )}
            </span>
          </button>
          {!compact && (
            <details
              className="native-equipment-description"
              open={expanded.has(item.id)}
              onToggle={(event) => {
                const open = event.currentTarget.open;
                setExpanded((previous) => {
                  if (previous.has(item.id) === open) return previous;
                  const next = new Set(previous);
                  if (open) next.add(item.id);
                  else next.delete(item.id);
                  return next;
                });
              }}
            >
              <summary>{t("Equipment details")}</summary>
              <dl>
                {Boolean(item.manufacturer) && (
                  <>
                    <dt>{t("Manufacturer")}</dt>
                    <dd>{String(item.manufacturer)}</dd>
                  </>
                )}
                {Boolean(item.description) && (
                  <>
                    <dt>{t("Description")}</dt>
                    <dd>{t(String(item.description))}</dd>
                  </>
                )}
                {Boolean(item.room_number) && (
                  <>
                    <dt>{t("Room")}</dt>
                    <dd>
                      <bdi>{String(item.room_number)}</bdi>
                    </dd>
                  </>
                )}
              </dl>
              {admin &&
                expanded.has(item.id) &&
                typeof appMedia(item).photo === "string" &&
                Boolean(appMedia(item).photo) && (
                  <EquipmentPrivatePhoto
                    path={String(appMedia(item).photo)}
                    item={item}
                  />
                )}
              {admin &&
                equipmentMediaLinks(item).map((url, index) => (
                  <a
                    key={url}
                    className="native-equipment-media"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("Equipment media")} {index + 1}
                  </a>
                ))}
              {admin && appAttachmentLinks(item).length > 0 && (
                <div className="native-equipment-attachments">
                  <strong>{t("Attachment links")}</strong>
                  <ul>
                    {appAttachmentLinks(item).map((url, index) => (
                      <li key={url}>
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          {t("Attachment")} {index + 1}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {admin &&
                Array.isArray(item.attachments) &&
                item.attachments.length > 0 && (
                  <div className="native-equipment-attachments">
                    <strong>{t("Attachments")}</strong>
                    <ul>
                      {item.attachments.map((attachment, index) => {
                        const value =
                          attachment && typeof attachment === "object"
                            ? (attachment as Record<string, unknown>)
                            : {};
                        const url = httpsLink(
                          typeof attachment === "string"
                            ? attachment
                            : value.url || value.src,
                        );
                        const label =
                          typeof attachment === "string"
                            ? attachment
                            : String(value.name || value.id || t("Attachment"));
                        return (
                          <li key={index}>
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {label}
                              </a>
                            ) : (
                              <bdi>{label}</bdi>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              {admin && onEdit && (
                <button
                  type="button"
                  className="button secondary small native-equipment-edit"
                  onClick={() => onEdit(item)}
                >
                  <Pencil size={14} aria-hidden="true" />
                  {t("Edit Equipment")}
                </button>
              )}
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
