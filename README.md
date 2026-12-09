# Syncra CRM — US Outbound Telecalling CRM

Next.js 15 (App Router) · TypeScript · Tailwind · Supabase (Auth, Postgres RLS, private Storage) · SignalWire Browser SDK (`@signalwire/js`) + Call Fabric & SWML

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

## 2. SignalWire Voice + WebRTC (`+12019089614`)
1. Ensure a public HTTPS tunnel is running toward `http://localhost:3000` (e.g. `cloudflared tunnel --url http://localhost:3000`) and set `SIGNALWIRE_WEBHOOK_BASE_URL` in `.env.local`.
2. Set `SIGNALWIRE_SPACE`, `SIGNALWIRE_PROJECT_ID`, `SIGNALWIRE_API_TOKEN`, `SIGNALWIRE_SIGNING_KEY`, and `SIGNALWIRE_FROM_NUMBER` in `.env.local`, then run:
   ```bash
   npm run setup-signalwire
   ```
   This automatically:
   - Creates (or updates) the **Syncra CRM Voice** Call Fabric SWML Webhook pointing to:
     - `<SIGNALWIRE_WEBHOOK_BASE_URL>/api/webhooks/signalwire/swml` (`POST`)
   - Saves `SIGNALWIRE_SWML_RESOURCE_ID` and `SIGNALWIRE_SWML_ADDRESS` in `.env.local`.
   - Links your US number (`SIGNALWIRE_FROM_NUMBER=+12019089614`) to the SWML Webhook for inbound callbacks.

### Call & Recording Flow
1. The browser softphone calls `POST /api/signalwire/token`, which idempotently mints a per-rep SignalWire Call Fabric Subscriber Access Token (SAT) for `telecrm_<repId>`.
2. When a rep clicks **Dial**, the browser creates a `call_logs` row and calls `client.dial(swmlAddress, { audio: true, video: false, userVariables: { call_log_id, candidate_id, sales_rep_id } })`.
3. SignalWire calls `/api/webhooks/signalwire/swml`, which verifies `call_log_id` and rep ownership against Supabase, then returns SWML that starts a dual-channel stereo MP3 `record_call` action and bridges (`connect`) to the candidate's verified phone number from `SIGNALWIRE_FROM_NUMBER`.
4. `/api/webhooks/signalwire/event` tracks the outbound PSTN leg (`ringing` → `answered` → `completed` / `busy` / `no-answer`) and updates `call_logs` + `candidates.last_called_at`.
5. `/api/webhooks/signalwire/recording` downloads the MP3 from SignalWire using Project Basic Auth and stores it in the private `call-recordings` Supabase bucket (accessible exclusively to Admins via 60s signed URLs).

> ⚖️ Several US states require **all-party consent** before a call is recorded. Make sure your call script announces the recording.

## Security model
| Layer | Sales | Admin |
|---|---|---|
| `candidates` | SELECT/UPDATE only rows assigned to them. A trigger limits edits to `status`, `notes`, `follow_up_at`, and `do_not_call` | Full CRUD |
| `call_logs` | INSERT their own logs only, no SELECT. History comes from `get_my_call_logs()`, which never returns recording columns | SELECT/UPDATE/DELETE |
| `storage: call-recordings` | No access | SELECT, via 60s signed URLs from `/api/recordings/signed-url` |
| Routes | `/dialer` only (middleware + layout check) | `/admin/**` only |
