# Reachout

An explainable cold-outreach web app for job seekers targeting Indian startups.  
Built with Next.js (App Router), TypeScript, Tailwind CSS, Zod, `pdfjs-dist`, `idb`, and Nodemailer—deployable free on Vercel with zero secrets.

## Two Run Modes (`APP_MODE`)

| Mode | Default? | LLM | CV Extraction | Email Test Inbox | Setup |
| --- | --- | --- | --- | --- | --- |
| **`hosted`** | Yes (Vercel) | `TemplateProvider` (deterministic, zero download) | Browser `pdf.js` + client-side parser | Runtime Ethereal preview URL (5/hr/IP, public URL) | **Zero env vars** |
| **`full`** | Local Docker | `OllamaProvider` (fallback to templates) | Browser `pdf.js` → `/api/parse-cv` (not stored) | Mailpit (`TEST_RECIPIENT` guard) | `docker compose up` |

Check active mode and providers anytime at `/health` (JSON) or `/about`.

## Quick Start

### Hosted Mode (Local Dev or Vercel)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. No `.env` file or API keys required.

### Full Mode (`docker compose up`)

```bash
docker compose up --build
# In another terminal (first run only):
docker compose exec ollama ollama pull llama3.2:1b
```

- App: `http://localhost:3000`
- Mailpit Web UI: `http://localhost:8025`

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Vercel deployment, Netlify/Cloudflare notes, troubleshooting, and *"Why two modes"* trade-offs.

## Architecture

```text
  [Browser: 5 Screens + IndexedDB (idb) + JSON Export/Import]
    1. Background (/)        ---> Browser pdf.js + rules (or Ollama JSON in full mode)
    2. Matches (/matches)    ---> lib/matching.ts + score-breakdown tooltip
    3. Profile (/founders/id)---> data/seed.json + data/founder-emails.verified.json ("Last verified")
    4. Review (/outreach/id) ---> TemplateProvider (hosted) / Ollama (full) + claims-check.ts
                             ---> POST /api/send-test-email (Ethereal in hosted, Mailpit in full)
    5. Tracker (/tracker)    ---> IndexedDB (statuses, Ethereal previewUrl, followUpAt, notes)

  [Offline Scripts (never run on Vercel)]
    data/startups_seed_verified_v2.csv --[scripts/import-seed.ts + Zod]--> data/seed.json (+ data/import-rejects.json)
    data/seed.json                     --[scripts/find-emails.ts]--------> data/founder-emails.verified.json
    fixtures/cvs + expected JSON       --[scripts/eval-cv.ts]------------> CV precision/recall report
```

## Multi-Source Email Discovery (`scripts/find-emails.ts`)

`scripts/find-emails.ts` does **not** run on Vercel; run it locally or from a small VPS with TCP port 25 egress open:

```bash
npm run find-emails -- --write-verified
```

Stages (each contributes `source`, `method`, `detail`, and `contribution` to `confidenceScore` in `0–1`):
1. **Company pattern inference**: Scans provided public URLs for any `@domain` email to infer company naming conventions.
2. **GitHub commit-author emails**: Queries public GitHub repo commits via the public API while ignoring `*noreply*` addresses and respecting rate limits.
3. **npm / PyPI maintainer metadata**: Queries public npm and PyPI metadata for maintainer emails matching `@domain`.
4. **Candidate patterns**: Generates `first@`, `first.last@`, `firstl@`, and `f.last@`.
5. **Verification**: Syntax check, MX lookup, `check-if-email-exists` CLI (if installed) or read-only SMTP `RCPT TO` + catch-all probe (never sends mail).

> **Port 25 Caveat**: Residential ISPs and serverless platforms block outbound TCP port 25. Run SMTP verification from a VPS where port 25 egress is open to produce `data/founder-emails.verified.json`.

## Outreach Compliance & Data Provenance

- **Browser PDF reading + transparent parsing**: Your PDF is read in your browser. In `hosted` mode, deterministic parsing runs client-side; when server parsing (`/api/parse-cv`) is called in `full`/AI mode, extracted text is sent to the server for parsing and is not stored or logged.
- **Public business contact data only**: Stored founder addresses are public business contact data kept strictly for evaluation, with source/evidence metadata and one-click opt-out removal on every Founder Profile screen. LinkedIn URLs are outbound links only and are never scraped.
- **Source stored per address**: Every address stores `confidenceScore`, `evidence[]`, and `checkedAt` (`Last verified`), shown on the Founder Profile screen.
- **Opt-out & deletion path**: Opt out and delete any founder's data on the Founder Profile screen, or purge all IndexedDB state via the footer (`Purge Data`), with **Export JSON** / **Import JSON** portability.

## Tests & Build

```bash
npm run lint
npm test
npm run eval-cv
APP_MODE=hosted npm run build
```
