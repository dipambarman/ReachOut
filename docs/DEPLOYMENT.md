# Deploying Reachout

Reachout supports two runtime modes controlled by `APP_MODE`:
- **`hosted` (default)**: Zero-setup serverless deployment for Vercel. Requires **no environment variables** and **no secrets**.
- **`full`**: Local Docker Compose stack bundling Next.js, Ollama, and Mailpit.

---

## 1. Deploy to Vercel (`hosted` mode — zero env vars)

1. Push this repository to GitHub/GitLab/Bitbucket.
2. Open [Vercel](https://vercel.com/new) and import the repository.
3. Leave **Environment Variables** completely empty (default `APP_MODE` is `hosted`).
4. Click **Deploy**.

### What works out of the box on Vercel
- **CV PDF reading & parsing**: Your PDF is read in your browser via `pdfjs-dist` (`public/pdf.worker.min.mjs`). In `hosted` mode deterministic parsing runs client-side; when server-side `/api/parse-cv` is used in `full` mode, extracted text is sent to the server for parsing and is not stored or logged.
- **Email drafting & Claims Check**: Runs deterministically on `TemplateProvider` in hosted mode (zero downloads, zero API keys, and server-side claims verification on test send).
- **Safe test sending**: Uses `nodemailer.createTestAccount()` (Ethereal) at runtime, locks the recipient to the Ethereal inbox, enforces best-effort 5 sends/IP/hour, and returns a clickable preview URL (**note: Ethereal preview links are public to anyone with the URL**).
- **Persistence**: User profile, drafts, tracker, and opt-outs live in browser **IndexedDB** (`idb`) with **Export JSON** / **Import JSON** portability.
- **Verified founder emails**: Read statically from `data/seed.json` and `data/founder-emails.verified.json` (precomputed offline before deploy).

---

## 2. Fallback Hosts (Netlify & Cloudflare Pages)

- **Netlify**: Import the repo with the standard Next.js runtime (`npm run build`). Zero env vars required; all API routes (`/api/draft-email`, `/api/parse-cv`, `/api/send-test-email`, `/health`) stay lightweight Node handlers with no native modules or disk writes.
- **Cloudflare Pages (`@cloudflare/next-on-pages`)**: Works for the static/client flows; note that Nodemailer's raw SMTP TCP socket for Ethereal requires Node compatibility (`nodejs_compat` flag) or deploying the API routes on a Node-compatible serverless host like Vercel or Netlify.

---

## 3. Running Full Mode Locally (`docker compose up`)

1. Ensure Docker Desktop is running.
2. Start the full stack (`Next.js` + `Ollama` + `Mailpit`):
   ```bash
   docker compose up --build
   ```
3. Pull the small local model into the `ollama` container (first run only):
   ```bash
   docker compose exec ollama ollama pull llama3.2:1b
   ```
4. Open:
   - App: `http://localhost:3000` (verify `APP_MODE: full` at `http://localhost:3000/about` or `/health`)
   - Mailpit inbox UI: `http://localhost:8025`

### Troubleshooting Full Mode
- **Ollama takes long or falls back to TemplateProvider**: Verify the model is pulled (`docker compose exec ollama ollama list`) and check `OLLAMA_MODEL` matches.
- **Test send rejected with 403**: Ensure the recipient entered in Screen 04 matches `TEST_RECIPIENT` (`demo@mailpit.local` by default in `docker-compose.yml`).
- **Port 3000 or 11434 already in use**: Stop any local `npm run dev` or host `ollama serve` before running `docker compose up`.

---

## 4. Refreshing Verified Founder Emails (VPS / Local)

`scripts/find-emails.ts` does **not** run on Vercel because serverless functions should stay fast and cloud hosts block outbound TCP port 25. Run it from a machine or small VPS with port 25 egress open:

```bash
npm run find-emails -- --write-verified
```

This writes `data/founder-emails.verified.json` (`address`, `status`, `confidenceScore`, `evidence[]`, `checkedAt`), which is committed and displayed with `"Last verified: <date>"` in the UI.

---

## 5. Why Two Modes? (Methodology Trade-Offs)

- **`hosted` vs `full` mode split**: Vercel serverless functions have short timeouts, no persistent disk, and no GPU for Ollama. Splitting into `hosted` (zero-secret defaults) and `full` (Docker Compose) lets reviewers test a live public URL immediately while preserving real local LLM + Mailpit demos.
- **Browser `pdf.js` + deterministic templates instead of server-side inference**: Moving PDF extraction to the browser and keeping `TemplateProvider` default in `hosted` mode keeps every serverless API route fast with zero model downloads and zero API keys. Trade-off: email phrasing is template-based in `hosted` mode unless you run `full` mode locally with Ollama.
- **Runtime Ethereal in `hosted` vs Mailpit in `full`**: Creating an Ethereal test account at runtime removes SMTP credential setup from Vercel while preventing any email from ever reaching a real inbox. Trade-off: Ethereal accounts are ephemeral per warm serverless instance, whereas local Mailpit persists all test mail during a Docker session.
- **IndexedDB + JSON Export/Import instead of hosted Postgres**: Avoids database provisioning and multi-tenant auth for a free demo. Trade-off: state is browser-local, mitigated by one-click JSON export/import across browsers.
- **Precomputed `founder-emails.verified.json` instead of live SMTP checks**: Port 25 egress is blocked on serverless platforms and residential ISPs. Running discovery offline into a committed JSON snapshot keeps the hosted UI fast and transparent with `"Last verified"` timestamps.
