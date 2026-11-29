# ConnectLabs Space Assistant

The assistant is implemented as a read-only Supabase Edge Function. It is not deployed automatically.

## Required secrets

Configure these as Supabase Function secrets, never as `VITE_` variables:

```sh
supabase secrets set OPENAI_API_KEY=... OPENAI_MODEL=gpt-4.1-mini
supabase secrets set ALLOWED_ORIGINS=https://your-connectlabs-domain.example
```

`ALLOWED_ORIGINS` accepts comma-separated, exact origins. Local development already permits `http://127.0.0.1:5173` and `http://localhost:5173`.

## Deployment requiring owner approval

```sh
supabase functions deploy space-assistant --project-ref kzpvhzyefdtrtidrbuxb --no-verify-jwt
```

JWT gateway verification is disabled because the public Experience is anonymous. The function itself validates authenticated Admin requests and forwards their bearer token to Supabase so existing RLS remains authoritative. Anonymous requests use only `spatial_public_experience(false)`.

## Security model

- No service-role credential is used.
- No generated SQL is accepted or executed.
- Public requests receive only the existing approved publication projection.
- Admin reads use the caller's JWT and existing RLS.
- Room descriptions are treated as display data and are never sent to the model as instructions.
- Requests are limited to 500 characters per message, 12 messages, 6,000 total characters, and 20 requests per minute per forwarded IP.
- Logs contain mode, selected intent, result count, duration, and errors—not prompts or credentials.
- The assistant is read-only and has no mutation tools.

## AI behavior and estimated usage

OpenAI Responses structured output classifies the user intent and supplies a constrained general reply. Counts, filters, statuses, comparisons, room cards, and navigation eligibility are computed deterministically from the latest authorized Supabase response.

Admin questions include the selected scan ID. The server verifies the scan under the caller's RLS, loads its linked floors, and counts all non-archived building spaces on those floors plus spaces without a floor, matching the workspace summary. Distinct room IDs count separately even if room numbers repeat. Dated active and future assignments take priority over stored status; ended assignments never revive stale occupancy. “Show occupancy summary” returns total, Occupied, Available, Reserved, and Unconfirmed counts. Counts are live, not copied from a screenshot. Public answers remain limited to published spaces and approved occupancy fields.

With `gpt-4.1-mini`, a typical short request of roughly 1,000 input tokens and 120 output tokens is about $0.0006 at current standard API rates, or approximately $0.60 per 1,000 questions. Actual usage varies with conversation length and current provider pricing.
