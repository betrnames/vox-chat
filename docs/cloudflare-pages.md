# Cloudflare Pages deployment (vox.chat)

The site is a Vite build (`dist/`) plus Pages Functions in `functions/api/*`.
Each function is a thin wrapper (`functions/_lib/vercelAdapter.js`) around the original
handler in `api/*.js`, so paths and responses are identical to the old Vercel setup.
No `nodejs_compat` flag is required.

## Pages project settings
- Git repo `betrnames/vox-chat`, production branch `master`
- Build command `npm run build`, output directory `dist`, Node 20+ (`NODE_VERSION`)

## Build-time variables (inlined by Vite into client JS)
- `VITE_VAPI_PUBLIC_KEY`, `VITE_VAPI_ASSISTANT_ID` (Call Now voice widget)
- optional: `VITE_VAPI_NOTIFY_TOOL_ID`

## Runtime variables / secrets (Functions)
- Lead forms: `FORMSPREE_ENDPOINT` (optional, has default), `GOOGLE_SHEET_ID`,
  `GOOGLE_SERVICE_ACCOUNT_JSON_BASE64` (or `GOOGLE_SERVICE_ACCOUNT_JSON`, or
  `GOOGLE_SERVICE_ACCOUNT_EMAIL` + `GOOGLE_PRIVATE_KEY`), optional `GOOGLE_SHEET_FORMAT`, `LEAD_SHEET_WEBHOOK_URL`
- SMS alerts: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `REVIEW_OWNER_PHONE`,
  optional `TWILIO_TRIAL`, `GOOGLE_REVIEW_URL`
- Chat widget: `XAI_API_KEY`, optional `XAI_MODEL`
- Voice: `VAPI_PHONE_NUMBER`, `VAPI_WEBHOOK_SECRET`, `VAPI_PRIVATE_KEY` (or `VAPI_API_KEY`),
  `VAPI_PHONE_NUMBER_ID`, `VAPI_TRANSFER_TOOL_ID`, `LUIS_PHONE_NUMBER`, `VOICE_OWNER_PHONE`,
  `VOICE_BUSINESS_NAME`, `VOICE_TRADE`, `VOICE_HOURS_JSON`, `VOICE_JOB_MINUTES`
- Calendar: `GOOGLE_CALENDAR_ID`, `GOOGLE_CALENDAR_TIMEZONE`

Local test: `npm run build && npx wrangler pages dev dist --binding NAME=value`.
Note: rate limits are per Worker isolate (in-memory), same best-effort behavior as on Vercel.
