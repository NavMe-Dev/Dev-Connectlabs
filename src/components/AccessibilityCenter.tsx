import { Modal } from "./Dialog";
import { AccessibilityOptions } from "./AccessibilityOptions";
import { t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";

export function AccessibilityCenter({
  onClose,
}: {
  data: Data;
  scan: Row;
  publicMode: boolean;
  selectedSpaceId?: string;
  ready: boolean;
  publishedSource: boolean;
  navigate: (space: Row) => Promise<boolean>;
  navigateEquipment?: (equipment: Row) => Promise<boolean>;
  onClose: () => void;
}) {
  useTranslation();
  const { reset } = useAccessibility();
  return (
    <Modal
      title={t("Accessibility Center")}
      drawer
      className="accessibility-center"
      onClose={onClose}
    >
      <div className="accessibility-content">
        <h3>{t("Visual Accessibility")}</h3>
        <AccessibilityOptions onReset={reset} />
        <p className="accessibility-note">
          {t("Accessibility settings apply only to this tab's session.")}
        </p>
      </div>
    </Modal>
  );
}
