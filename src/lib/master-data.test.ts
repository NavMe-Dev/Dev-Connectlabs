import { expect, it } from "vitest";
import { exportDML, masterValues, type MasterField } from "./master-data";
const fields: MasterField[] = [
  {
    name: "id",
    type: "uuid",
    editable: false,
    required: false,
    nullable: false,
    default: null,
  },
  {
    name: "name",
    type: "text",
    editable: true,
    required: true,
    nullable: false,
    default: null,
  },
  {
    name: "sort_order",
    type: "integer",
    editable: true,
    required: false,
    nullable: false,
    default: "0",
  },
  {
    name: "amenities",
    type: "ARRAY",
    editable: true,
    required: false,
    nullable: false,
    default: "'{}'::text[]",
  },
  {
    name: "description",
    type: "text",
    editable: true,
    required: false,
    nullable: false,
    default: "''::text",
  },
];
it("validates record fields and excludes immutable IDs", () => {
  expect(
    masterValues(
      fields,
      { id: "forged", name: " Lab ", sort_order: "2", amenities: '["WiFi"]' },
      false,
    ),
  ).toEqual({ name: "Lab", sort_order: 2, amenities: ["WiFi"] });
  expect(() =>
    masterValues(fields, { name: "Lab", sort_order: "1.5" }, false),
  ).toThrow("valid number");
  expect(() =>
    masterValues(fields, { name: "Lab", amenities: '{"not":"array"}' }, false),
  ).toThrow("JSON array");
  expect(() => masterValues(fields, {}, false)).toThrow("required");
  expect(
    masterValues(fields, { name: "Lab", description: "" }, true),
  ).toMatchObject({ description: "" });
});
it("exports an insert-only SQL snapshot with escaped values and array syntax", () => {
  const sql = exportDML("spaces", fields, [
    {
      id: "record",
      name: "O'Brien'); DROP TABLE users; --",
      amenities: ["WiFi", "Car park"],
    },
  ]);
  expect(sql).toContain("SET LOCAL standard_conforming_strings = on");
  expect(sql).toContain("'O''Brien''); DROP TABLE users; --'");
  expect(sql).toContain("ARRAY['WiFi', 'Car park']::text[]");
  expect(sql).toContain("ON CONFLICT DO NOTHING");
  expect(sql).not.toContain("DELETE FROM");
  expect(() => exportDML("auth.users" as never, fields, [])).toThrow(
    "Unknown record type",
  );
});
