# Ask Craig submission and owner workflow

Activated on 11 November 2026 after explicit user approval.
[The applied migration](../supabase/migrations/20261111164448_ask_craig_enquiries.sql)
is recorded in `mrlljcfrybwwhdcbouqr` and `submit-enquiry` version 1 is active.
The reviewed draft was moved into the active migration directory with the hosted
history timestamp. Unrelated pending migrations and the production frontend were
not deployed.

## Data flow

The Experience drawer sends a JSON request to `submit-enquiry`, using only the
frontend publishable key. It does not read or refresh an admin session. The Edge
Function validates the request, then invokes the service-only
`spatial_submit_enquiry` RPC. Only a successful database receipt causes the form
to display success. No email provider is called and no marketing subscription is
created.

The verified form values are first name, last name, company, email, optional
phone, interest, referral source and message. Browser and server share the same
validation module and exact dropdown options. The reference has no consent
checkbox; the stored `consent` value remains null. No additional user-facing
field is introduced.

Context includes the building, optional scan, optional space and the source
(`general` or `space`). The server uses the existing public-experience projection
to verify publication and association, then derives the room number and
Matterport model ID itself. It accepts no client-supplied room/model display
values. A space must still be published; submitting an enquiry does not reserve
it or change occupancy. The room/model text is retained as a historical snapshot
if the corresponding scan or space is later removed.

## Privacy and authorization

`spatial_enquiries` has RLS. Anonymous clients have no table privileges and cannot
invoke the submission RPC. Authenticated owners may select the explicit enquiry
display columns for their own buildings and update only `status`, restricted to
`new`, `contacted` or `closed`. Other accounts cannot read or update those rows.
Form values, associations and the internal request fingerprint cannot be edited
through the owner API. The legacy membership table does not grant access.

The existing owner UI loads enquiries lazily through `loadEnquiries(buildingId)`;
enquiry contact information is not added to the global workspace or public
experience payload. Existing authentication and publication logic remain intact.

The Edge Function's service credential is server-only. Its shared handler returns
safe errors without logging or returning contact details, database internals,
credentials or network addresses. It sends `Cache-Control: no-store` and accepts
only exact configured origins, with the two existing local HTTP origins included.
There is no wildcard. The current project has not enabled local HTTPS.

## Spam protection and retries

The server rejects a filled honeypot, invalid fields and bodies larger than
32 KiB, including chunked requests. The database enforces shared fixed hourly
limits across Edge isolates: twenty accepted submissions per network and five
per email address. Network/email bucket identifiers are HMAC-SHA256 digests
using the server credential; raw addresses are not stored in the throttle table.
The network address comes from the Supabase gateway's forwarded client header.
Expired throttle buckets are pruned by subsequent submission transactions.

Each immutable attempt has a random UUID. The drawer retains it across transport
failures. A service-generated normalized payload fingerprint binds that UUID to
the submitted values and context. The database serializes identical UUIDs and
throttle buckets with transaction advisory locks. Replaying the same attempt
returns its existing receipt before applying publication/rate checks; it cannot
create a second row. Reusing the UUID with different data returns a conflict.
Intentional edits after failure start a new attempt. An in-flight form is locked
to keep its payload stable.

If the schema or function is not active, the UI explains the failure and retains
entered values. It does not report a successful submission. The owner panel
explains a missing reviewed migration instead of failing the whole workspace.

## Verification

- `npm test -- src/lib/enquiries.test.ts`: shared fields/options, validation,
  anonymous transport, stable retries and scoped/status-only owner API.
- `node --test scripts/test-enquiry-handler.mjs`: server validation, exact CORS,
  payload size, honeypot, private digests and safe error/rate handling.
- `node scripts/test-enquiries-database.mjs`: isolated PGlite rehearsal of the
  approved ConnectLabs schema including the enquiry migration. It checks public read,
  insert and RPC denial; cross-account isolation; owner status-only updates;
  published context; persisted room/model snapshots; null consent; receipt replay;
  durable limits; concurrent duplicate requests; and unchanged spaces/occupancy.

The database script never connects to a hosted project. Hosted persistence was
verified separately after approval: a browser submission and a contextual API
submission saved correctly; receipt replay produced no duplicate; the owner
could read and update status while another authenticated identity saw zero rows;
anonymous HTTP reads were denied. The two synthetic enquiries were removed by
their exact generated IDs and verification values. Existing application-row
hashes were unchanged. Deno is not installed locally, so native `deno check` is
unavailable, but the deployed hosted runtime compiled and served the function.

The implementation follows Supabase's current documentation for
[Edge Function authentication](https://supabase.com/docs/guides/functions/auth-legacy-jwt),
[RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and
[CLI v3 hosted-change behavior](https://supabase.com/changelog/supabase-cli-v3).
