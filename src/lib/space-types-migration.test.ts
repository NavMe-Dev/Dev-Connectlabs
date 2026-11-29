import migrationSql from "../../supabase/migrations/20261111190620_inventory_space_type_check.sql?raw";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { SPACE_TYPES_BY_CATEGORY } from "./space-categories";

const legacyTypes = [
  "Private office",
  "Shared office",
  "Dedicated desk",
  "Hot desk zone",
  "Meeting room",
  "Conference room",
  "Coworking area",
  "Other",
];

it("the applied CHECK contains exactly the dropdown inventory values plus all eight legacy values", () => {
  const values = [...migrationSql.matchAll(/^\s*'([^']+)'[,]?\s*$/gm)].map(
    (match) => match[1],
  );
  const expected = [
    ...new Set([
      ...legacyTypes,
      ...Object.values(SPACE_TYPES_BY_CATEGORY).flat(),
    ]),
  ];
  expect(new Set(values).size).toBe(35);
  expect([...values].sort()).toEqual(expected.sort());
  expect(migrationSql).not.toMatch(
    /\b(update|insert|delete)\s+(public\.)?spatial_/i,
  );
  expect(migrationSql).not.toContain("spatial_spaces_category_check");
});

it("the applied migration accepts inventory types without modifying existing rooms", async () => {
  // Isolated SQL rehearsal, never a connection to a hosted project.
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.spatial_spaces (
        id integer generated always as identity primary key,
        type text not null constraint spatial_spaces_type_check
          check (type in ('Private office','Shared office','Dedicated desk','Hot desk zone','Meeting room','Conference room','Coworking area','Other')),
        category text check (category in ('Lab','Office','Common','Support / circulation')),
        office_number text, occupancy jsonb, marker jsonb, polygon jsonb,
        equipment jsonb, public_published boolean default true
      );
      insert into public.spatial_spaces(type,category,office_number,occupancy,marker,polygon,equipment)
      values ('Private office',null,'L-12','{"company":"original","status":"Available"}','[1,2,3]','[[0,0],[1,0],[1,1]]','["equipment-original"]');
    `);
    for (const type of legacyTypes)
      await db.query(
        "insert into public.spatial_spaces(type,category) values ($1,'Office')",
        [type],
      );
    const before = await db.query<Record<string, unknown>>(
      "select * from public.spatial_spaces",
    );
    const categoryBefore = (
      await db.query(
        "select pg_get_constraintdef(oid) as definition from pg_constraint where conname='spatial_spaces_category_check'",
      )
    ).rows;
    await expect(
      db.query(
        "insert into public.spatial_spaces(type,category) values ('Core Lab','Lab')",
      ),
    ).rejects.toThrow();
    await db.exec(migrationSql);
    expect(
      (await db.query("select * from public.spatial_spaces")).rows,
    ).toEqual(before.rows);
    expect(
      (
        await db.query(
          "select pg_get_constraintdef(oid) as definition from pg_constraint where conname='spatial_spaces_category_check'",
        )
      ).rows,
    ).toEqual(categoryBefore);
    for (const [category, types] of Object.entries(SPACE_TYPES_BY_CATEGORY)) {
      for (const type of types) {
        const result = await db.query(
          "insert into public.spatial_spaces(type,category) values ($1,$2) returning type,category",
          [type, category],
        );
        expect(result.rows).toEqual([{ type, category }]);
      }
    }
    await db.query(
      "update public.spatial_spaces set type='Small Lab' where office_number='L-12'",
    );
    expect(
      (
        await db.query(
          "select * from public.spatial_spaces where office_number='L-12'",
        )
      ).rows,
    ).toEqual([{ ...before.rows[0], type: "Small Lab" }]);
    await db.query(
      "update public.spatial_spaces set type='Private office' where office_number='L-12'",
    );
    await db.query(
      "update public.spatial_spaces set occupancy = $1 where id=1",
      ['{"company":"updated"}'],
    );
    expect(
      (
        await db.query<{ type: string }>(
          "select type from public.spatial_spaces where id=1",
        )
      ).rows[0].type,
    ).toBe("Private office");
    await expect(
      db.query("insert into public.spatial_spaces(type) values (null)"),
    ).rejects.toThrow();
    for (const invalid of [
      "Unknown type",
      "small lab",
      "Private Office",
      "",
      "Glass Wash/AutoClave",
    ]) {
      await expect(
        db.query(
          "insert into public.spatial_spaces(type,category) values ($1,'Lab')",
          [invalid],
        ),
      ).rejects.toThrow();
    }
    await expect(
      db.query(
        "insert into public.spatial_spaces(type,category) values ('Core Lab','invalid')",
      ),
    ).rejects.toThrow();
  } finally {
    await db.close();
  }
}, 15000);
