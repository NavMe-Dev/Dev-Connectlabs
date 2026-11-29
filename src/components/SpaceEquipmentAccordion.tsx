import { useId, useState } from "react";
import { ChevronDown, ChevronUp, Wrench } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { equipmentLabel } from "../lib/equipment";
import type { Row } from "../lib/types";
import "./SpaceEquipmentAccordion.css";

export function SpaceEquipmentAccordion({
  items,
  room,
  className,
  onSelect,
}: {
  items: Row[];
  room: string;
  className: string;
  onSelect: (item: Row) => void;
}) {
  useTranslation();
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const list = (
    <div className="room-equipment-list" role="list">
      {items.map((item) => {
        const name = equipmentLabel(item);
        return (
          <div key={item.id} role="listitem">
            <button
              type="button"
              className="room-equipment-item"
              title={name}
              onClick={() => onSelect(item)}
            >
              <Wrench size={14} aria-hidden="true" />
              <span className="room-equipment-name">{name}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
  return (
    <section
      className={`room-equipment ${className}`}
      aria-label={t("Equipment in {{value0}}", { value0: room })}
    >
      <button
        type="button"
        className="room-equipment-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        aria-label={t("Equipment ({{value0}}) in {{value1}}", {
          value0: items.length,
          value1: room,
        })}
        onClick={() => setExpanded((current) => !current)}
      >
        <Wrench size={14} aria-hidden="true" />
        <span className="room-equipment-heading">
          {t("Equipment")} <span>({items.length})</span>
        </span>
        {expanded ? (
          <ChevronUp size={16} aria-hidden="true" />
        ) : (
          <ChevronDown size={16} aria-hidden="true" />
        )}
      </button>
      <div
        id={panelId}
        className="room-equipment-collapse"
        data-expanded={expanded}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="room-equipment-collapse-inner">{list}</div>
      </div>
    </section>
  );
}
