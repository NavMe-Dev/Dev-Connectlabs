import assert from "node:assert/strict";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";
const { db, tourId, owner, buildingId } = await openLocalNarrationStaging();
try {
  await db.query(
    "update public.spatial_buildings set public_published=true where id=$1",
    [buildingId],
  );
  await db.query(
    "update public.spatial_floors set public_published=true where building_id=$1",
    [buildingId],
  );
  const get = async () =>
    (
      await db.query(
        `select spatial_private.tour_validate_version(id,draft_version_id,'[{"language":"en-US","voice":"female"}]'::jsonb,true) result from public.guided_tours where id=$1`,
        [tourId],
      )
    ).rows[0].result;
  const recorded = await get();
  assert.ok(recorded.blockers.some((b) => b.code === "narration_not_ready"));
  const save = async (transform) =>
    db.transaction(async (tx) => {
      const row = (
        await tx.query(
          "select t.draft_revision,v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
          [tourId],
        )
      ).rows[0];
      transform(row.document);
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        owner,
      ]);
      const result = (
        await tx.query(
          "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) result",
          [
            tourId,
            row.draft_revision,
            JSON.stringify(row.document),
            crypto.randomUUID(),
          ],
        )
      ).rows[0].result;
      assert.equal(result.status, "saved");
    });
  await save((doc) => (doc.draft.playbackMode = "browser-speech"));
  const browser = await get();
  assert.equal(browser.counts.required_assets, 0);
  assert.equal(browser.counts.approved_assets, 0);
  assert.ok(
    !browser.blockers.some((b) => /narration|caption|asset/.test(b.code)),
  );
  // All unrelated blockers must remain exactly the same.
  assert.deepEqual(
    browser.blockers,
    recorded.blockers.filter((b) => b.code !== "narration_not_ready"),
  );
  const manifest = (
    await db.query(
      `select spatial_private.tour_build_manifest(id,draft_version_id,'[{"language":"en-US","voice":"female"}]') result from public.guided_tours where id=$1`,
      [tourId],
    )
  ).rows[0].result;
  assert.equal(manifest.playbackMode, "browser-speech");
  assert.ok(manifest.stops[0].variants["en-US"].female.narration);
  assert.equal(manifest.stops[0].variants["en-US"].female.assetId, undefined);
  await db.query(
    `insert into spatial_private.guided_tour_model_catalog(scan_id,model_id,sweeps,provider) select t.scan_id,t.model_id,jsonb_build_array(jsonb_build_object('id',s.sweep_id,'enabled',true,'floor_id',s.floor_id)),'isolated-fixture' from public.guided_tours t join public.guided_tour_stops s on s.version_id=t.draft_version_id where t.id=$1`,
    [tourId],
  );
  await save(
    (doc) =>
      (doc.resolved_stops[0].source = {
        type: "custom_poi",
        id: "tour-only:" + doc.resolved_stops[0].id,
        tourOnly: true,
      }),
  );
  assert.equal(
    (await get()).ready,
    true,
    JSON.stringify((await get()).blockers),
  );
  const published = await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      owner,
    ]);
    return (
      await tx.query(
        `select public.guided_tour_publish(id,draft_revision,'[{"language":"en-US","voice":"female"}]',true) result from public.guided_tours where id=$1`,
        [tourId],
      )
    ).rows[0].result;
  });
  assert.equal(published.status, "published");
  await db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    assert.equal(
      (
        await tx.query("select public.guided_tour_public_status($1) result", [
          published.version_id,
        ])
      ).rows[0].result.available,
      true,
    );
  });
  await save((doc) => (doc.resolved_stops[0].tracks["en-US"].narration = ""));
  assert.ok((await get()).blockers.some((b) => b.code === "script_missing"));
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      await tx.query(`select public.guided_tour_publish($1,1,null,true)`, [
        tourId,
      ]);
    }),
  );
  console.log(
    "PASS: browser speech requires no media; recorded safeguards, location/camera blockers, missing description and anonymous publication protection retained.",
  );
} finally {
  await db.close();
}
