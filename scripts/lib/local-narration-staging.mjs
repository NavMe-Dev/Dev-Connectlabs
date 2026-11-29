import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  createGuidedTourTestDatabase,
  seedGuidedTourTestDatabase,
  GUIDED_TOUR_STAGING_IDS as ids,
} from "./guided-tour-test-db.mjs";

/** Seeds a deterministic synthetic test stop into isolated local SQL.
 * Fixture bearer identities and Storage metadata are not Supabase Auth/Storage.
 */
export async function openLocalNarrationStaging({ dataDir, stopFixture } = {}) {
  const db = await createGuidedTourTestDatabase({ dataDir });
  const existing = (
    await db.query(
      "select t.id,t.building_id,v.document->'resolved_stops'->0->>'id' as stop_id from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.title='LOCAL C-3 narration review' order by t.created_at limit 1",
    )
  ).rows[0];
  const fixture = stopFixture
    ? structuredClone(stopFixture)
    : JSON.parse(
        await readFile(
          new URL(
            "../../tests/fixtures/local-narration-stop.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
  if (existing)
    return {
      db,
      tourId: existing.id,
      stopId: existing.stop_id,
      owner: ids.owner,
      buildingId: existing.building_id,
    };
  await seedGuidedTourTestDatabase(db);
  await db.query(
    "insert into public.spatial_buildings(id,owner_id,name) values($1,$2,$3)",
    [fixture.buildingId, ids.owner, "LOCAL C-3 source copy"],
  );
  await db.query(
    "insert into public.spatial_floors(id,building_id,name,floor_number) values($1,$2,$3,7)",
    [fixture.floorId, fixture.buildingId, "LOCAL C-3 floor"],
  );
  await db.query(
    "insert into public.spatial_scans(id,building_id,name,model_id,original_url) values($1,$2,$3,$4,$5)",
    [
      fixture.scanId,
      fixture.buildingId,
      "LOCAL C-3 scan",
      fixture.modelId,
      `https://my.matterport.com/show/?m=${fixture.modelId}`,
    ],
  );
  await db.query(
    "insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values($1,$2,$3)",
    [fixture.buildingId, fixture.scanId, fixture.floorId],
  );
  const source = structuredClone(fixture.tracks["en-US"]);
  fixture.tracks = { "en-US": source };
  fixture.media = {};
  const doc = {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft: {
      itinerary: "custom",
      order: [fixture.id],
      stops: {
        [fixture.id]: {
          scripts: { "en-US": source.narration },
          viewpoint: fixture.viewpoint,
          cameraSequence: fixture.sequenceReview || fixture.cameraSequence,
        },
      },
      customStops: {
        [fixture.id]: {
          id: fixture.id,
          title: "C-3",
          scripts: { "en-US": source.narration },
        },
      },
    },
    resolved_stops: [fixture],
  };
  const tourId = await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      ids.owner,
    ]);
    const made = (
      await tx.query(
        "select public.guided_tour_create($1,$2,$3,$4) as result",
        [
          fixture.scanId,
          fixture.modelId,
          "LOCAL C-3 narration review",
          randomUUID(),
        ],
      )
    ).rows[0].result;
    const tour = (
      await tx.query(
        "select draft_revision from public.guided_tours where id=$1",
        [made.tour_id],
      )
    ).rows[0];
    const saved = (
      await tx.query(
        "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) as result",
        [made.tour_id, tour.draft_revision, JSON.stringify(doc), randomUUID()],
      )
    ).rows[0].result;
    if (saved.status !== "saved")
      throw new Error("Local C-3 draft setup failed.");
    return made.tour_id;
  });
  // Local bucket configuration only. No migration or hosted bucket is changed.
  await db.query(
    "update storage.buckets set allowed_mime_types=array_append(allowed_mime_types,'text/vtt') where id='guided-tour-drafts' and not ('text/vtt'=any(allowed_mime_types))",
  );
  return {
    db,
    tourId,
    stopId: fixture.id,
    owner: ids.owner,
    buildingId: fixture.buildingId,
  };
}
