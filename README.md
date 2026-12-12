# Syncra CRM — US Outbound Telecalling CRM

Next.js 15 (App Router) · TypeScript · Tailwind · Supabase (Auth, Postgres RLS, private Storage) · Twilio Voice JS SDK (`@twilio/voice-sdk`) + TwiML

## Quick start (Local)

```bash
npm install
npm run dev                  # http://localhost:3000
```

## 1. Supabase
1. Create a project, then run **`supabase/schema.sql`** in the SQL editor. It creates the tables, RLS, analytics RPCs and the private `call-recordings` bucket.
2. Copy the URL, publishable/anon key and service-role key into `.env.local`.
3. Create the first admin: `npm run create-admin -- admin@company.com 'StrongP@ss1' "Admin Name"`
4. (Recommended) Turn off public sign-ups: Auth → Providers → Email → disable "Allow new users to sign up".

## 2. Twilio Voice + browser calling
1. Run a public HTTPS tunnel to `http://localhost:3000` (e.g. `cloudflared tunnel --url http://localhost:3000`) and set `TWILIO_WEBHOOK_BASE_URL` in `.env.local`.
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `TWILIO_FROM_NUMBER` (a voice number you own in Twilio) and, ideally, `TWILIO_AUTH_TOKEN` (for webhook signature checks) in `.env.local`, then run:
   ```bash
   npm run setup-twilio
   ```
   This:
   - Creates (or updates) the **Syncra CRM Voice** TwiML App with Voice URL `<TWILIO_WEBHOOK_BASE_URL>/api/webhooks/twilio/voice` (`POST`).
   - Saves `TWILIO_TWIML_APP_SID` in `.env.local`.
   - Points `TWILIO_FROM_NUMBER` at the same Voice URL for inbound calls.
3. Trial accounts can only call verified numbers; upgrade the account to call leads.

### Call & Recording Flow
1. The browser softphone calls `POST /api/twilio/token`, which mints a 1-hour Voice access token (identity `telecrm_<repId>`, outgoing grant for the TwiML App). The SDK refreshes it before expiry.
2. When a rep clicks **Dial**, the browser creates a `call_logs` row and calls `device.connect({ params: { call_log_id, candidate_id, sales_rep_id } })`.
3. Twilio requests `/api/webhooks/twilio/voice`, which checks the `call_log_id`, that the caller identity matches the log's rep, and do-not-call, then returns TwiML that `<Dial>`s the candidate from `TWILIO_FROM_NUMBER` with `answerOnBridge` and dual-channel recording.
4. `/api/webhooks/twilio/status` tracks the candidate leg (`ringing` → `in-progress` → `completed` / `busy` / `no-answer`) and updates `call_logs` + `candidates.last_called_at`.
5. `/api/webhooks/twilio/recording` downloads the MP3 with the API key and stores it in the private `call-recordings` Supabase bucket (Admins only, via 60s signed URLs).
6. Inbound calls to `TWILIO_FROM_NUMBER` are logged in `incoming_calls` and forwarded to `TWILIO_INBOUND_FORWARD_NUMBER` if set; `/api/webhooks/twilio/incoming` tracks that leg and emails the lead's rep on a missed call.

> ⚖️ Several US states require **all-party consent** before a call is recorded. Make sure your call script announces the recording.

## Security model
| Layer | Sales | Admin |
|---|---|---|
| `candidates` | SELECT/UPDATE only rows assigned to them. A trigger limits edits to `status`, `notes`, `follow_up_at`, and `do_not_call` | Full CRUD |
| `call_logs` | INSERT their own logs only, no SELECT. History comes from `get_my_call_logs()`, which never returns recording columns | SELECT/UPDATE/DELETE |
| `storage: call-recordings` | No access | SELECT, via 60s signed URLs from `/api/recordings/signed-url` |
| Routes | `/dialer` only (middleware + layout check) | `/admin/**` only |
