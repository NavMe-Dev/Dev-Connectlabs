import { randomUUID, createHash } from "node:crypto";

export const NARRATION_LANGUAGES = [
  "en-US",
  "es-US",
  "fr-FR",
  "ar",
  "zh-CN",
  "ja-JP",
  "pt-BR",
];
const digest = (text) => createHash("sha256").update(text).digest("hex");
const marker = (job) =>
  (job.billable_units || []).find((unit) => unit.kind === "local_control");
const localUnits = (job) =>
  (job.billable_units || []).filter((unit) => unit.kind !== "local_control");
const isLocal = (job) => Boolean(marker(job));
const publicJob = (job) => ({
  ...job,
  cancelled: marker(job)?.cancelled === true,
  retryable:
    isLocal(job) &&
    localUnits(job).every((unit) =>
      ["local-chatterbox", "local-m2m100"].includes(unit.provider),
    ),
  selection: marker(job)?.selection,
  force_regenerate: marker(job)?.regenerate === true,
});

/** Shared trusted administration backend. Reuses existing operational rows and RPCs.
 * No SQL definitions, permissions, published records or schema are changed.
 * db is a private, parameterized PostgreSQL/PGlite connection, never a browser client.
 */
export function createLocalNarrationQueue({ db, onCancel = () => {} }) {
  let activeJob = null;
  const trusted = (fn, actor = "") =>
    db.transaction(async (tx) => {
      await tx.query(
        "select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub',$1,true)",
        [actor],
      );
      return fn(tx);
    });
  // JSON payloads are pre-encoded strings. Bind them as text before casting:
  // Postgres.js v4 otherwise JSON.stringify()s server-typed jsonb a second time.
  const call = async (tx, action, payload = {}) =>
    (
      await tx.query(
        "select public.guided_tour_generation($1,$2::text::jsonb) as result",
        [action, JSON.stringify(payload)],
      )
    ).rows[0].result;
  async function permitted(tx, tourId, lock = false) {
    const row = (
      await tx.query(
        "select id from public.guided_tours where id=$1 and spatial_private.tour_owner(id)" +
          (lock ? " for update" : ""),
        [tourId],
      )
    ).rows[0];
    if (!row) throw new Error("Building permission is required.");
  }
  async function status(tourId, actor) {
    return trusted(async (tx) => {
      await permitted(tx, tourId);
      return (
        await tx.query(
          "select * from spatial_private.guided_tour_generation_jobs where tour_id=$1 order by created_at desc limit 100",
          [tourId],
        )
      ).rows.map(publicJob);
    }, actor);
  }
  async function enqueue(payload) {
    return trusted(async (tx) => {
      const result = await call(tx, "enqueue", payload);
      let job = result.job;
      // Never take ownership of a prior external-provider reservation.
      if (
        !isLocal(job) &&
        !job.provider_started &&
        localUnits(job).length === 0
      ) {
        job = (
          await tx.query(
            "update spatial_private.guided_tour_generation_jobs set billable_units=billable_units||$2::text::jsonb where id=$1 returning *",
            [
              job.id,
              JSON.stringify([
                {
                  kind: "local_control",
                  characters: 0,
                  provider: "local-chatterbox",
                  version: 1,
                },
              ]),
            ],
          )
        ).rows[0];
      }
      return { ...result, job: publicJob(job) };
    }, payload.actor_id);
  }
  async function control(action, { tour_id, actor_id, job_id }) {
    const result = await trusted(async (tx) => {
      await permitted(tx, tour_id);
      const job = (
        await tx.query(
          "select * from spatial_private.guided_tour_generation_jobs where id=$1 and tour_id=$2 for update",
          [job_id, tour_id],
        )
      ).rows[0];
      if (!job || !isLocal(job))
        throw new Error("Local generation job unavailable.");
      // Match the dispatcher's job-then-tour lock order during cancellation.
      await permitted(tx, tour_id, true);
      if (action === "cancel") {
        if (job.status === "completed" || job.status === "stale")
          throw new Error("This job has already finished.");
        const units = job.billable_units.map((unit) =>
          unit.kind === "local_control" ? { ...unit, cancelled: true } : unit,
        );
        return (
          await tx.query(
            "update spatial_private.guided_tour_generation_jobs set status='failed',error='Cancelled by administrator.',provider_started=false,current_unit=null,lease_token=null,lease_until=null,billable_units=$2::text::jsonb,updated_at=now() where id=$1 returning *",
            [job.id, JSON.stringify(units)],
          )
        ).rows[0];
      }
      if (
        !["failed", "needs_attention"].includes(job.status) ||
        marker(job).cancelled
      )
        throw new Error("This job cannot be resumed.");
      if (!publicJob(job).retryable)
        throw new Error(
          "An external or unknown provider reservation requires usage review before retrying.",
        );
      // The next existing RPC validates expected tracks and actor permissions again.
      return (
        await tx.query(
          "update spatial_private.guided_tour_generation_jobs set status='queued',error=null,provider_started=false,current_unit=null,lease_token=null,lease_until=null,updated_at=now() where id=$1 returning *",
          [job.id],
        )
      ).rows[0];
    }, actor_id);
    if (action === "cancel") onCancel(job_id);
    return { job: publicJob(result) };
  }
  async function recording(payload, force) {
    const {
      tour_id,
      actor_id,
      stop_id,
      source_hash,
      language,
      voice,
      request_id,
    } = payload;
    if (
      !NARRATION_LANGUAGES.includes(language) ||
      !["female", "male"].includes(voice)
    )
      throw new Error("Choose a valid language and voice.");
    return trusted(async (tx) => {
      // Serialize creation and lock jobs before the tour, matching worker RPCs.
      await tx.query("select pg_advisory_xact_lock(71827141809)");
      const pending = (
        await tx.query(
          "select * from spatial_private.guided_tour_generation_jobs where tour_id=$1 and stop_id=$2 and status in ('queued','running','needs_attention','failed') order by created_at desc for update",
          [tour_id, stop_id],
        )
      ).rows;
      await permitted(tx, tour_id, true);
      const previous = (
        await tx.query(
          "select * from spatial_private.guided_tour_generation_jobs where actor_id=$1 and request_id=$2",
          [actor_id, request_id],
        )
      ).rows[0];
      if (previous) {
        const selection = marker(previous)?.selection;
        if (
          previous.tour_id !== tour_id ||
          previous.stop_id !== stop_id ||
          previous.source_hash !== source_hash ||
          selection?.language !== language ||
          selection?.voice !== voice ||
          marker(previous)?.regenerate !== force
        )
          throw new Error("Request ID already used for different narration.");
        return { job: publicJob(previous), reused: true };
      }
      const row = (
        await tx.query(
          `select jsonb_build_object('tracks',s->'tracks') as stop,
        spatial_private.tour_content_hash(s->'tracks'->'en-US') as content_hash,
        (select jsonb_object_agg(key,spatial_private.tour_content_hash(value)) from jsonb_each(s->'tracks')) as expected
        from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id,
        lateral jsonb_array_elements(v.document->'resolved_stops') s where t.id=$1 and s->>'id'=$2 and coalesce(v.document#>>'{draft,playbackMode}','recorded')<>'browser-speech'`,
          [tour_id, stop_id],
        )
      ).rows[0];
      if (
        !row ||
        digest(row.stop.tracks?.["en-US"]?.narration || "") !== source_hash
      )
        throw new Error(
          "Save the current English narration script before generating audio.",
        );
      const script = row.stop.tracks?.[language]?.narration;
      if (typeof script !== "string" || !script.trim() || script.length > 5000)
        throw new Error("Narration must contain 1–5000 characters.");
      for (const job of pending) {
        if (!isLocal(job)) {
          if (["queued", "running", "needs_attention"].includes(job.status))
            throw new Error(
              "An existing provider reservation requires administrator review.",
            );
          continue;
        }
        if (marker(job)?.cancelled) continue;
        const same =
          job.source_hash === source_hash &&
          JSON.stringify(job.expected_tracks) ===
            JSON.stringify(row.expected) &&
          marker(job)?.selection?.language === language &&
          marker(job)?.selection?.voice === voice;
        if (
          same &&
          (!force || marker(job)?.regenerate === true) &&
          (force
            ? ["queued", "running"]
            : ["queued", "running", "needs_attention", "failed"]
          ).includes(job.status)
        )
          return { job: publicJob(job), reused: true };
        // A newly saved script revokes old local leases. Cached files remain
        // immutable; the worker cannot register them for the edited description.
        if (!same || force)
          await tx.query(
            "update spatial_private.guided_tour_generation_jobs set status='stale',error='Description changed; generating the current saved description.',provider_started=false,current_unit=null,lease_token=null,lease_until=null,updated_at=now() where id=$1",
            [job.id],
          );
      }
      const reusable = force
        ? null
        : (
            await tx.query(
              `select id from public.guided_tour_media where tour_id=$1 and stable_stop_id=$2
        and language_code=$3 and voice_profile=$4 and script_sha256=$5 and content_sha256=$6
        and provider='local-chatterbox' and media_type='audio/mpeg' and license->>'status'='permitted'
        and approval_status<>'rejected' and revoked_at is null and file_verified_at is not null
        and playback_validated_at is not null and published_storage_bucket='guided-tour-published'
        and published_storage_path is not null order by created_at desc limit 1`,
              [
                tour_id,
                stop_id,
                language,
                voice,
                digest(script),
                row.expected[language],
              ],
            )
          ).rows[0];
      const metadata = [
        {
          kind: "local_control",
          characters: 0,
          provider: "local-chatterbox",
          version: 2,
          regenerate: force,
          selection: { language, voice },
          retry_count: 0,
        },
      ];
      const job = (
        await tx.query(
          `insert into spatial_private.guided_tour_generation_jobs
        (request_id,tour_id,actor_id,stop_id,source_hash,source_content_hash,source_track,expected_tracks,input_hash,voices,total_units,translated,completed_units,billable_units,status,assets)
        values($1,$2,$3,$4,$5,$6,$7::text::jsonb,$8::text::jsonb,spatial_private.tour_sha256(($8::text::jsonb)::text),$9::text::jsonb,2,true,$10,$11::text::jsonb,$12,$13::text::jsonb) returning *`,
          [
            request_id,
            tour_id,
            actor_id,
            stop_id,
            source_hash,
            row.content_hash,
            JSON.stringify(row.stop.tracks["en-US"]),
            JSON.stringify(row.expected),
            JSON.stringify([voice]),
            reusable ? 2 : 1,
            JSON.stringify(metadata),
            reusable ? "completed" : "queued",
            JSON.stringify(
              reusable ? { [`${language}:${voice}`]: reusable.id } : {},
            ),
          ],
        )
      ).rows[0];
      return { job: publicJob(job), reused: Boolean(reusable) };
    }, actor_id);
  }
  const generate = (payload) => recording(payload, false);
  const regenerate = (payload) => recording(payload, true);
  async function syncSavedDescriptions() {
    // Read only authoritative saved drafts. The actor is the real last editor,
    // and generate() rechecks their current building permission transactionally.
    // This resumes work even when a browser closes immediately after saving.
    const candidates = (
      await db.query(
        `select t.id as tour_id,t.updated_by as actor_id,s->>'id' as stop_id,
       spatial_private.tour_sha256(s#>>'{tracks,en-US,narration}') as source_hash
       from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id,
       lateral jsonb_array_elements(v.document->'resolved_stops') s
       where t.updated_by is not null and coalesce(v.document#>>'{draft,playbackMode}','recorded') <> 'browser-speech' and coalesce(v.document#>>'{draft,tourState}','')=''
       and length(trim(coalesce(s#>>'{tracks,en-US,narration}',''))) between 1 and 5000
       and not exists(select 1 from public.guided_tour_media m where m.tour_id=t.id and m.stable_stop_id=s->>'id'
         and m.language_code='en-US' and m.voice_profile='female' and m.provider='local-chatterbox'
         and m.media_type='audio/mpeg' and m.license->>'status'='permitted'
         and m.script_sha256=spatial_private.tour_sha256(s#>>'{tracks,en-US,narration}')
         and m.content_sha256=spatial_private.tour_content_hash(s#>'{tracks,en-US}')
         and m.approval_status<>'rejected' and m.revoked_at is null and m.file_verified_at is not null
         and m.playback_validated_at is not null and m.published_storage_bucket='guided-tour-published'
         and m.published_storage_path is not null)
       and not exists(select 1 from spatial_private.guided_tour_generation_jobs q where q.tour_id=t.id
         and q.stop_id=s->>'id' and q.source_hash=spatial_private.tour_sha256(s#>>'{tracks,en-US,narration}')
         and q.expected_tracks=(select jsonb_object_agg(key,spatial_private.tour_content_hash(value)) from jsonb_each(s->'tracks'))
         and q.status in ('queued','running','needs_attention','failed')
         and q.billable_units @> '[{"kind":"local_control","selection":{"language":"en-US","voice":"female"}}]'::jsonb)
       order by t.updated_at desc limit 100`,
      )
    ).rows;
    let queued = 0,
      skipped = 0;
    for (const candidate of candidates) {
      try {
        const result = await generate({
          ...candidate,
          language: "en-US",
          voice: "female",
          request_id: randomUUID(),
        });
        if (!result.reused) queued++;
        else skipped++;
      } catch {
        // A deleted stop, concurrent edit or revoked owner is never bypassed.
        // Other independent stops can still become ready.
        skipped++;
      }
    }
    return { inspected: candidates.length, queued, skipped };
  }
  async function rpc(action, payload = {}) {
    return trusted(async (tx) => {
      if (action === "claim") {
        await tx.query("select pg_advisory_xact_lock(71827141807)");
        // Only this local provider's expired leases are safe to recover for free.
        const expired = (
          await tx.query(
            "select * from spatial_private.guided_tour_generation_jobs where status='running' and lease_until<now() for update",
          )
        ).rows;
        for (const job of expired)
          if (isLocal(job) && publicJob(job).retryable)
            await tx.query(
              "update spatial_private.guided_tour_generation_jobs set status='queued',provider_started=false,current_unit=null,lease_token=null,lease_until=null,error='Local worker restarted; resuming cached progress.',updated_at=now() where id=$1",
              [job.id],
            );
        if (
          (
            await tx.query(
              "select id from spatial_private.guided_tour_generation_jobs where status='running' and lease_until>now() limit 1",
            )
          ).rows.length
        )
          return null;
        const job = (
          await tx.query(
            "select * from spatial_private.guided_tour_generation_jobs where status='queued' and billable_units @> '[{\"kind\":\"local_control\"}]'::jsonb and not exists(select 1 from jsonb_array_elements(billable_units) u where u->>'kind'='local_control' and coalesce((u->>'next_retry_at')::timestamptz,'-infinity')>now()) order by created_at for update skip locked limit 1",
          )
        ).rows[0];
        if (!job || !isLocal(job)) return null;
        const claimed = (
          await tx.query(
            "update spatial_private.guided_tour_generation_jobs set status='running',lease_token=$2,lease_until=now()+interval '10 minutes',updated_at=now() where id=$1 returning *",
            [job.id, randomUUID()],
          )
        ).rows[0];
        activeJob = publicJob(claimed);
        return activeJob;
      }
      if (action === "register") {
        const asset = payload.asset;
        const prior = (
          await tx.query(
            "select * from public.guided_tour_media where storage_path=$1",
            [asset.storage_path],
          )
        ).rows[0];
        if (prior) {
          const job = (
            await tx.query(
              "select * from spatial_private.guided_tour_generation_jobs where id=$1 for update",
              [payload.job_id],
            )
          ).rows[0];
          if (
            !job ||
            !isLocal(job) ||
            !job.provider_started ||
            job.current_unit !== `${asset.language}:${asset.voice}` ||
            job.lease_token !== payload.lease_token ||
            !job.voices.includes(asset.voice) ||
            !NARRATION_LANGUAGES.includes(asset.language) ||
            asset.stop_id !== job.stop_id ||
            asset.mime_type !== "audio/mpeg"
          )
            throw new Error("Generation lease unavailable.");
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
            job.actor_id,
          ]);
          await permitted(tx, job.tour_id, true);
          await checkpointInTransaction(tx, job);
          const matching = (
            await tx.query(
              `select * from public.guided_tour_media where id=$1 and tour_id=$2 and stable_stop_id=$3
            and language_code=$4 and voice_profile=$5 and storage_bucket=$6 and media_type='audio/mpeg' and provider=$7
            and checksum=$8 and script_sha256=$9 and content_sha256=$10 and captions=$11::text::jsonb and license=$12::text::jsonb
            and duration_ms=$13 and revoked_at is null and approval_status<>'rejected'`,
              [
                prior.id,
                job.tour_id,
                job.stop_id,
                asset.language,
                asset.voice,
                asset.storage_bucket,
                asset.provider,
                asset.checksum,
                asset.script_sha256,
                job.expected_tracks[asset.language],
                JSON.stringify(asset.captions),
                JSON.stringify(asset.license),
                asset.duration_ms,
              ],
            )
          ).rows[0];
          if (!matching)
            throw new Error(
              "Previously registered narration conflicts with this job. Inspect it before retrying.",
            );
          // A crash between registration and verification must not duplicate the
          // immutable asset or become permanently stuck on its unique path.
          return matching;
        }
      }
      if (action === "fail") {
        const job = (
          await tx.query(
            "select * from spatial_private.guided_tour_generation_jobs where id=$1 for update",
            [payload.job_id],
          )
        ).rows[0];
        const result = await call(tx, action, payload);
        const control = marker(job || {}),
          retries = Number(control?.retry_count || 0);
        const recoverable =
          /storage|upload|network|fetch|timeout|timed out|worker.*(exit|stop|restart)|process failure|inference failed|econn|temporar|disabled|interruption/i.test(
            String(payload.error || ""),
          );
        if (
          job &&
          isLocal(job) &&
          publicJob(job).retryable &&
          !control.cancelled &&
          recoverable &&
          retries < 3
        ) {
          const delay = [5000, 20000, 60000][retries];
          const units = job.billable_units.map((unit) =>
            unit.kind === "local_control"
              ? {
                  ...unit,
                  retry_count: retries + 1,
                  next_retry_at: new Date(Date.now() + delay).toISOString(),
                }
              : unit,
          );
          await tx.query(
            "update spatial_private.guided_tour_generation_jobs set status='queued',error=$2,provider_started=false,current_unit=null,lease_token=null,lease_until=null,billable_units=$3::text::jsonb,updated_at=now() where id=$1 and status in ('failed','needs_attention')",
            [
              job.id,
              `Retrying narration automatically (${retries + 1}/3): ${String(payload.error).slice(0, 350)}`,
              JSON.stringify(units),
            ],
          );
        }
        return result;
      }
      const result = await call(tx, action, payload);
      if (action === "asset" || action === "reuse")
        await tx.query(
          "update spatial_private.guided_tour_generation_jobs set error=null where id=$1 and status='completed'",
          [payload.job_id],
        );
      if (action === "translations") {
        const review = Object.fromEntries(
          Object.entries(payload.tracks || {})
            .filter(([, track]) => track.translationReview)
            .map(([language, track]) => [language, track.translationReview]),
        );
        await tx.query(
          `update spatial_private.guided_tour_generation_jobs set billable_units=(
          select jsonb_agg(case when u->>'kind'='local_control' then u||$2::text::jsonb else u end order by ord)
          from jsonb_array_elements(billable_units) with ordinality a(u,ord)) where id=$1`,
          [payload.job_id, JSON.stringify({ translation_review: review })],
        );
      }
      if (action === "start" && result.status === "reserved") {
        await tx.query(
          `update spatial_private.guided_tour_generation_jobs set billable_units=(
          select jsonb_agg(case when ord=jsonb_array_length(billable_units) then u||$2::text::jsonb else u end order by ord)
          from jsonb_array_elements(billable_units) with ordinality a(u,ord)) where id=$1`,
          [
            payload.job_id,
            JSON.stringify({
              provider:
                payload.unit === "translate"
                  ? "local-m2m100"
                  : "local-chatterbox",
              api_cost_usd: 0,
            }),
          ],
        );
      }
      return result;
    });
  }
  async function current(job) {
    const row = (
      await db.query(
        `select t.building_id,s->'tracks' as tracks from public.guided_tours t
        join public.guided_tour_versions v on v.id=t.draft_version_id,
        lateral jsonb_array_elements(v.document->'resolved_stops') s
        where t.id=$1 and s->>'id'=$2`,
        [job.tour_id, job.stop_id],
      )
    ).rows[0];
    if (!row?.tracks) throw new Error("Saved stop unavailable.");
    return { buildingId: row.building_id, tracks: row.tracks };
  }
  async function checkpointInTransaction(tx, job) {
    const row = (
      await tx.query(
        `select q.id from spatial_private.guided_tour_generation_jobs q
        join public.guided_tours t on t.id=q.tour_id join public.guided_tour_versions v on v.id=t.draft_version_id,
        lateral jsonb_array_elements(v.document->'resolved_stops') s
        where q.id=$1 and q.status='running' and q.lease_token=$2 and q.lease_until>now()
        and s->>'id'=q.stop_id and spatial_private.tour_owner(t.id)
        and q.expected_tracks=(select jsonb_object_agg(key,spatial_private.tour_content_hash(value)) from jsonb_each(s->'tracks'))`,
        [job.id, job.lease_token],
      )
    ).rows[0];
    if (!row)
      throw new Error("Generation lease unavailable or stop content changed.");
  }
  async function checkpoint(job) {
    return trusted((tx) => checkpointInTransaction(tx, job), job.actor_id);
  }
  async function renew(job = activeJob) {
    if (!job) return true;
    const result = await db.query(
      "update spatial_private.guided_tour_generation_jobs set lease_until=now()+interval '10 minutes',updated_at=now() where id=$1 and lease_token=$2 and status='running' and lease_until>now() returning id",
      [job.id, job.lease_token],
    );
    return result.rows.length === 1;
  }
  async function existing(job, language, voice, hash) {
    return (
      (
        await db.query(
          `select id from public.guided_tour_media where tour_id=$1 and stable_stop_id=$2 and language_code=$3
      and voice_profile=$4 and script_sha256=$5 and content_sha256=$6 and provider='local-chatterbox'
      and media_type='audio/mpeg' and approval_status<>'rejected' and revoked_at is null
      and file_verified_at is not null and playback_validated_at is not null
      and published_storage_bucket='guided-tour-published' and published_storage_path is not null
      and license->>'status'='permitted'
      order by created_at desc limit 1`,
          [
            job.tour_id,
            job.stop_id,
            language,
            voice,
            hash,
            job.expected_tracks[language],
          ],
        )
      ).rows[0] || null
    );
  }
  return {
    status,
    enqueue,
    control,
    regenerate,
    generate,
    syncSavedDescriptions,
    rpc,
    current,
    checkpoint,
    renew,
    existing,
    active: () => activeJob,
    release: () => {
      activeJob = null;
    },
  };
}
