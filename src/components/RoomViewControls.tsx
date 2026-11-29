import { ArrowLeft, ArrowRight, Focus, RotateCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { t, useTranslation } from "../i18n";

export function RoomViewControls({
  roomNumber,
  onLookLeft,
  onLookRight,
  onSavedView,
  onLookAround,
}: {
  roomNumber: string;
  onLookLeft: () => void;
  onLookRight: () => void;
  onSavedView: () => void;
  onLookAround: () => void;
}) {
  useTranslation();
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        host.current
          ?.querySelector<HTMLButtonElement>(".room-view-trigger")
          ?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const actions = [
    { label: t("Look left"), icon: ArrowLeft, onClick: onLookLeft },
    { label: t("Look right"), icon: ArrowRight, onClick: onLookRight },
    { label: t("Saved view"), icon: Focus, onClick: onSavedView },
    { label: t("Look around"), icon: RotateCw, onClick: onLookAround },
  ];

  return (
    <div
      ref={host}
      className="room-view-controls"
      role="group"
      aria-label={t("Room views")}
      data-open={open}
    >
      {open && (
        <div className="room-view-menu" id={menuId}>
          <strong>{roomNumber}</strong>
          <div className="room-view-actions">
            {actions.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onClick();
                }}
              >
                <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        type="button"
        className="room-view-trigger"
        aria-label={t("Room views")}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="room-view-trigger-ring" aria-hidden="true" />
      </button>
    </div>
  );
}
