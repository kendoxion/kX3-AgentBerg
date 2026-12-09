# Kx3AG Backend Gateway (Cloudflare Workers + Hono + D1/KV)

Zero-secrets API gateway for **Kx3AG**. All LLM, Perplexity, Search, and Voice API keys stay strictly inside Cloudflare Worker Secrets — **never inside `Kx3AG.apk`**.

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Health check |
| `POST /v1/auth/exchange` | Exchange personal access key for signed JWT access & refresh tokens |
| `POST /v1/auth/refresh` | Refresh expired access token |
| `GET /v1/config` | User quota, feature flags, recommended model, app version |
| `GET /v1/app/update` | App update metadata compatible with Kx3AG `UpdateChecker` |
| `GET /v1/models` | Dynamic catalog of models enabled by your configured secrets |
| `POST /v1/chat/completions` | Zero-buffer SSE streaming proxy + `kx3/auto` router + 429/5xx failover |
| `POST /v1/search` | Server-side web search proxy (Tavily → Brave → Perplexity Sonar) |
| `POST /v1/audio/transcriptions` | OpenAI STT proxy |
| `POST /v1/audio/speech` | OpenAI TTS proxy |
| `GET/PUT /v1/sync/snapshot` | Opaque client-encrypted E2EE backup blob (memories/agents/prompts) |
| `POST/DELETE /v1/admin/keys` | Create/revoke per-user access keys (header: `X-Kx3-Admin-Token`) |

## 1-Click Automated Deploy (Windows)

Run [`DEPLOY-CLOUDFLARE.bat`](DEPLOY-CLOUDFLARE.bat) or:

```powershell
cd backend
powershell -ExecutionPolicy Bypass -File .\deploy-cloudflare.ps1
```

The script automatically signs in to Cloudflare, creates/reuses D1 + KV, patches `wrangler.jsonc`, applies `schema.sql`, generates `JWT_SECRET` + `ADMIN_TOKEN`, prompts for your AI provider keys, deploys 24/7, and verifies `/health`.

## Manual Deploy to Cloudflare Workers

```bash
cd backend
npm install

# 1. Create D1 database and KV namespace, paste IDs into wrangler.jsonc
npx wrangler d1 create kx3ag-gateway-db
npx wrangler kv namespace create RATE_LIMIT_KV

# 2. Apply schema
npx wrangler d1 execute kx3ag-gateway-db --remote --file=./schema.sql

# 3. Set secrets (zero keys in git or APK!)
npx wrangler secret put JWT_SECRET
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put PERPLEXITY_API_KEY
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put OPENROUTER_API_KEY

# 4. Deploy
npm run deploy
```

## Local Development & Tests

```bash
cp .dev.vars.example .dev.vars
npm run typecheck
npm test
npm run dev
```
