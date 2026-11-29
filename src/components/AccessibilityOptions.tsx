import {
  AlignLeft,
  CaseSensitive,
  Check,
  Contrast,
  Droplets,
  ImageOff,
  Link2,
  MousePointer2,
  Pause,
  RotateCcw,
  MoveHorizontal,
  TextCursorInput,
  Type,
  UnfoldVertical,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";

function next<T>(values: readonly T[], current: T): T {
  return values[(values.indexOf(current) + 1) % values.length];
}

export function AccessibilityOptions({ onReset }: { onReset: () => void }) {
  useTranslation();
  const { preferences: p, reducedMotion, update } = useAccessibility();
  const tile = (
    label: string,
    Icon: LucideIcon,
    active: boolean,
    value: string,
    action: () => void,
    level = 0,
    steps = 0,
  ) =>
    ![
      "Contrast",
      "Bigger Text",
      "Pause Animations",
      "Highlight Links",
    ].includes(label) ? null : (
      <button
        key={label}
        type="button"
        className="accessibility-tile"
        aria-label={t(label)}
        aria-pressed={active}
        onClick={action}
        title={`${t(label)}: ${t(value)}`}
      >
        {active && (
          <Check
            className="accessibility-tile-check"
            size={14}
            aria-hidden="true"
          />
        )}
        <Icon size={25} strokeWidth={1.65} aria-hidden="true" />
        <span className="accessibility-tile-label">{t(label)}</span>
        <span className="accessibility-tile-value">{t(value)}</span>
        {steps > 0 && (
          <span className="accessibility-tile-steps" aria-hidden="true">
            {Array.from({ length: steps }, (_, index) => (
              <i key={index} data-active={index < level} />
            ))}
          </span>
        )}
      </button>
    );
  return (
    <section
      className="accessibility-quick"
      aria-label={t("Accessibility options")}
    >
      <div className="accessibility-tile-grid">
        {tile(
          "Contrast",
          Contrast,
          p.contrastMode !== "default",
          {
            default: "Default",
            invert: "Invert colors",
            dark: "High contrast",
            light: "Light contrast",
          }[p.contrastMode],
          () =>
            update({
              contrastMode: next(
                ["default", "invert", "dark", "light"] as const,
                p.contrastMode,
              ),
            }),
          ["default", "invert", "dark", "light"].indexOf(p.contrastMode),
          3,
        )}
        {tile(
          "Highlight Links",
          Link2,
          p.underlineLinks,
          p.underlineLinks ? "On" : "Off",
          () => update({ underlineLinks: !p.underlineLinks }),
        )}
        {tile(
          "Bigger Text",
          Type,
          p.scale > 1,
          `${p.scale * 100}%`,
          () => update({ scale: next([1, 1.25, 1.5, 2] as const, p.scale) }),
          [1, 1.25, 1.5, 2].indexOf(p.scale),
          3,
        )}
        {tile(
          "Text Spacing",
          MoveHorizontal,
          p.textSpacing > 0,
          p.textSpacing ? `${p.textSpacing} / 3` : "Default",
          () =>
            update({ textSpacing: next([0, 1, 2, 3] as const, p.textSpacing) }),
          p.textSpacing,
          3,
        )}
        {tile(
          "Pause Animations",
          Pause,
          reducedMotion,
          reducedMotion ? "On" : "Off",
          () => update({ motion: p.motion === "reduce" ? "system" : "reduce" }),
        )}
        {tile(
          "Hide Images",
          ImageOff,
          p.hideImages,
          p.hideImages ? "On" : "Off",
          () => update({ hideImages: !p.hideImages }),
        )}
        {tile(
          "Dyslexia Friendly",
          CaseSensitive,
          p.dyslexia !== "off",
          { off: "Off", friendly: "Readable font", legible: "Monospace font" }[
            p.dyslexia
          ],
          () =>
            update({
              dyslexia: next(
                ["off", "friendly", "legible"] as const,
                p.dyslexia,
              ),
            }),
          ["off", "friendly", "legible"].indexOf(p.dyslexia),
          2,
        )}
        {tile(
          "Cursor",
          MousePointer2,
          p.cursor !== "default",
          {
            default: "Default",
            large: "Large cursor",
            guide: "Reading guide",
            mask: "Reading mask",
          }[p.cursor],
          () =>
            update({
              cursor: next(
                ["default", "large", "guide", "mask"] as const,
                p.cursor,
              ),
            }),
          ["default", "large", "guide", "mask"].indexOf(p.cursor),
          3,
        )}
        {tile(
          "Tooltips",
          TextCursorInput,
          p.tooltips,
          p.tooltips ? "On" : "Off",
          () => update({ tooltips: !p.tooltips }),
        )}
        {tile(
          "Line Height",
          UnfoldVertical,
          p.lineHeight > 0,
          p.lineHeight ? `${p.lineHeight} / 3` : "Default",
          () =>
            update({ lineHeight: next([0, 1, 2, 3] as const, p.lineHeight) }),
          p.lineHeight,
          3,
        )}
        {tile(
          "Text Align",
          AlignLeft,
          p.textAlign !== "default",
          {
            default: "Default",
            left: "Left",
            center: "Center",
            right: "Right",
            justify: "Justify",
          }[p.textAlign],
          () =>
            update({
              textAlign: next(
                ["default", "left", "center", "right", "justify"] as const,
                p.textAlign,
              ),
            }),
          ["default", "left", "center", "right", "justify"].indexOf(
            p.textAlign,
          ),
          4,
        )}
        {tile(
          "Saturation",
          Droplets,
          p.saturation !== "default",
          {
            default: "Default",
            low: "Low saturation",
            high: "High saturation",
            grayscale: "Grayscale",
          }[p.saturation],
          () =>
            update({
              saturation: next(
                ["default", "low", "high", "grayscale"] as const,
                p.saturation,
              ),
            }),
          ["default", "low", "high", "grayscale"].indexOf(p.saturation),
          3,
        )}
      </div>
      <button
        type="button"
        className="button primary accessibility-reset"
        onClick={onReset}
      >
        <RotateCcw size={17} aria-hidden="true" />
        {t("Reset to Defaults")}
      </button>
    </section>
  );
}
