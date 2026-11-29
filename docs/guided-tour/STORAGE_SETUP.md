# Guided tour Storage setup

This is a manual release guide for the existing ConnectLabs Supabase project. The implementation does not create another project, apply hosted migrations, deploy functions, import the configured draft, or publish content automatically. Complete staging verification and obtain the consolidated production release approval before using these steps against production.

## Release inputs

Keep the authoritative configured draft export and its checksum outside the public build. The required production source is the administrator-confirmed 14-active, 2-deleted draft; a test fixture, another browser's 16-stop template, or a local audio manifest is not a substitute. Preserve the original export until two independent authenticated browser sessions have confirmed the imported server content, captures, sequences, scripts, POIs, ordering, and Deleted bin.

Review the target project's applied migrations and existing schema first. The proposed additive migration is [`20261127081901_guided_tour_shared_publication.sql`](../../supabase/migrations/20261127081901_guided_tour_shared_publication.sql), building on the earlier guided-tour foundation. Apply only the reviewed migration set through the authorized release process; do not reset or seed the production database.

## Buckets and object permissions

| Bucket                  | Contents                                           | Access                                                                                               |
| ----------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `guided-tour-drafts`    | New owner uploads awaiting verification/review     | Private; authorized building owner reads and creates new paths. Registered objects become immutable. |
| `guided-tour-published` | Immutable verified copies for approved publication | Private; service writes copies, owners may inspect them, public playback uses the checked function.  |
| `guided-tour-audio`     | Existing legacy recordings                         | Retained privately for compatibility.                                                                |

The migration creates the two new private buckets with a 30,000,000-byte file limit and explicit Storage policies. Keep their `public` flags false. Anonymous visitors must not receive Storage SELECT, upload, replace, or delete permissions. Do not replace the owner predicate with a rule allowing every authenticated account.

The draft upload path is:

```text
<building-id>/<tour-id>/<encoded-stop-id>/<script-sha256>/<language>/<female-or-male>/<new-uuid>.wav
```

The verification service writes the published copy at:

```text
<building-id>/<tour-id>/<asset-id>/<audio-sha256>.wav
```

Every replacement uses a fresh draft path and a new asset ID. Publication copies are never upserted. A retry downloads an existing immutable copy, checks its checksum, and reuses it only if the bytes match. Do not manually edit Storage metadata or remove referenced recordings to work around a readiness blocker.

## Edge Function and secrets

The exact function name is **`guided-tour-media`**. Its entry point is [`supabase/functions/guided-tour-media/index.ts`](../../supabase/functions/guided-tour-media/index.ts); include the referenced `_shared/guided-tour-media-*` files when deploying the bundle.

The checked configuration in [`supabase/config.toml`](../../supabase/config.toml) is:

```toml
[functions.guided-tour-media]
verify_jwt = false
```

Gateway JWT verification is disabled so anonymous visitors can request approved recordings. Administrative POST requests still require a bearer JWT: the handler calls `auth.getUser`, verifies the exact building owner, and reads the requested asset or scan through the caller's RLS context. Anonymous GET requests instead pass the server's published-version and asset-membership checks. Do not deploy a version of the handler that omits these internal checks.

Confirm the following server-side values in the existing project's Edge runtime. Never add the secret values to `VITE_` variables, source control, browser logs, or recording URLs.

| Variable                      | Purpose                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| `SUPABASE_URL`                | Existing project's API URL.                                                          |
| `SUPABASE_ANON_KEY`           | Caller/anonymous client used for RLS and public publication RPCs.                    |
| `SUPABASE_SERVICE_ROLE_KEY`   | Private byte verification, immutable copy creation, and restricted service receipts. |
| `ALLOWED_ORIGINS`             | Additional exact approved browser origins, separated by commas.                      |
| `MATTERPORT_API_TOKEN_ID`     | Existing authorized Matterport Model API credential; server only.                    |
| `MATTERPORT_API_TOKEN_SECRET` | Corresponding Model API secret; server only.                                         |

The Supabase runtime normally supplies its project variables. Confirm that the deployed project provides the names this function uses. The handler includes the local development origins and the existing ConnectLabs production origins; add only exact staging origins needed for the release.

Model API credentials have not been established by the source implementation. The verifier does not buy access or activate a paid provider. Missing credentials, insufficient existing account permissions, an unsupported response, or a mismatch between API location IDs and saved SDK sweep IDs keeps publication blocked. Resolve those conditions with authorized existing access and a successful model check; never insert an owner-authored catalogue as trusted verification.

## Manual deployment

Use a staging target first. In the reviewed release environment, inspect the installed CLI version and `supabase functions deploy --help`, explicitly select the intended existing project, and deploy only `guided-tour-media` with the configuration above. The [Supabase deployment guide](https://supabase.com/docs/guides/functions/deploy) describes the deployment workflow. CLI behavior and remote-target flags vary by installed version, so verify the command before executing a hosted change. The Supabase Dashboard deployment workflow may also be used if it includes the complete reviewed entry point and shared files.

After approval, repeat the reviewed deployment against the existing production project and confirm the function's gateway JWT setting. No redeployment is needed for subsequent approved tour content changes; those use the database publication workflow.

## Recording verification

The initial trusted decoder supports PCM and IEEE-float WAV, up to 30 MB. Convert compressed files such as MP3 to a supported WAV before upload. The broader bucket MIME allowlist is compatibility configuration; it does not mean the verification service approves every container. A future compressed-audio decoder requires separate implementation and validation.

For each selected stop, language, and voice:

1. Save the current shared draft and its localized script.
2. Provide the recording, ordered timed captions, recording source, license/permission evidence, required attribution, and an explicit publication-rights confirmation.
3. Upload through the narration panel. The server checks the current saved stop and script revision before registering the asset.
4. Verify the private bytes. The function checks SHA-256, sample data, actual duration, caption bounds, rights metadata, and the immutable publication copy before recording a service receipt.
5. Listen to the exact uploaded recording and explicitly review content before approving. Verification does not approve narration.

If upload registration succeeds but verification fails, the private registered asset remains available for a verification retry. Do not reupload or delete the original recovery file solely because a network response was interrupted.

## Staging acceptance

Confirm owner uploads/reads and denial for unrelated administrators and anonymous requests. Prove that registered objects and published copies cannot be overwritten through the browser. Exercise a real supported recording, an invalid/truncated file, changed bytes, invalid captions, missing rights, a stale script, and unauthorized verification. Confirm private copies are created and approval remains a separate action.

For public playback, request a real approved staging version through `guided-tour-media?version=<uuid>&asset=<uuid>`. Verify `Cache-Control: no-store`, checksum correctness, and denial for draft assets, assets outside the version, and revoked content. A valid model catalogue and actual Matterport navigation test remain separate requirements. Synthetic database fixtures and mocked provider responses are not evidence of a successful live model check.

See [PUBLISHING_WORKFLOW.md](PUBLISHING_WORKFLOW.md) for the content release process and [NARRATION_STORAGE.md](NARRATION_STORAGE.md) for the implementation contracts and playback limits.
