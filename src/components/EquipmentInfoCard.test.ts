import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import i18n from "../i18n";
import { EquipmentInfoCard } from "./EquipmentInfoCard";

const item = {
  id: "instrument",
  name: "Approved Instrument",
  description: "Approved engineering equipment.",
  manufacturer: "Acme",
  equipment_model: "ABC-123",
  model_id: "model123456",
  matterport_tag_id: "native-instrument",
};
const props = {
  item,
  sdk: null,
  host: createRef<HTMLDivElement>(),
  onClose: () => {},
  shareUrl: "https://example.test/experience?equipment=instrument",
};

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("equipment card disclosure", () => {
  it("keeps details collapsed while an arrived-location share action remains visible", () => {
    const html = renderToStaticMarkup(
      createElement(EquipmentInfoCard, { ...props, admin: false }),
    );
    expect(html).toContain("Selected Equipment");
    expect(html).toContain("Approved Instrument");
    expect(html).toContain('aria-expanded="false"');
    const controlledId = html.match(/aria-controls="([^"]+)"/)?.[1];
    expect(controlledId).toBeTruthy();
    expect(html).toContain(`id="${controlledId}" hidden=""`);
    const detailsStart = html.indexOf(`id="${controlledId}"`);
    const hiddenSection = html.slice(detailsStart);
    expect(hiddenSection).toContain("Approved engineering equipment.");
    expect(hiddenSection).not.toContain("Share location");
    expect(html.slice(0, detailsStart)).toContain("Share location");
    expect(html).not.toContain("Equipment tag ID");
  });

  it("retains full admin details with an explicitly supplied share action", () => {
    const html = renderToStaticMarkup(
      createElement(EquipmentInfoCard, { ...props, admin: true }),
    );
    expect(html).not.toContain("equipment-info-toggle");
    expect(html).not.toContain('class="equipment-info-details"');
    expect(html).not.toMatch(/\shidden=/);
    expect(html).toContain("Approved engineering equipment.");
    expect(html).toContain("ABC-123");
    expect(html).toContain("Equipment tag ID");
    expect(html).toContain("native-instrument");
    expect(html).toContain("Share location");
  });

  it("localizes the public disclosure using the existing translation", async () => {
    await i18n.changeLanguage("es");
    const html = renderToStaticMarkup(
      createElement(EquipmentInfoCard, { ...props, admin: false }),
    );
    expect(html).toContain("Ver detalles");
  });
});
