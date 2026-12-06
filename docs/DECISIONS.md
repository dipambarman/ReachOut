# Architecture & Product Decisions

Concise summary of key trade-offs made in Reachout:

- **Bundled JSON seed + `localStorage` instead of Postgres/SQLite**: Avoids database hosting costs and native binary issues on serverless Vercel deploys. Trade-off: user state and opt-outs are per-browser, and seed updates require re-running `npm run import-seed`.
- **`OllamaProvider` for local LLM + `TemplateProvider` fallback**: Lets local runs use Ollama for CV extraction and email phrasing while guaranteeing zero-key operation when Ollama is offline. Trade-off: deterministic fallback is simpler prose when no local model is running.
- **Strict entity/metric `claims-check.ts` instead of LLM-as-judge**: Prevents circular hallucination and catches fabricated companies, mismatched role titles, and wrong year counts deterministically. Trade-off: heavily paraphrased edits may need alignment with stored terms.
- **Hard `TEST_EMAIL_TO` send guard in `lib/send-guard.ts` + API route**: Eliminates accidental cold emails to real founders during demos or tests. Trade-off: requires setting `TEST_EMAIL_TO` in `.env` before live test-sending works.
- **`pdfjs-dist` primary + `pdf-parse` fallback for CV PDFs**: Modern `pdfjs-dist` handles XRef streams and newer PDF exports that break `pdf-parse`'s 2018 `pdf.js` bundle. Trade-off: image-only scanned PDFs still require pasting text in Option B.
- **Multi-source `scripts/find-emails.ts` with `confidenceScore` (0–1) & `evidence[]`**: Combines domain pattern inference, public GitHub commits (ignoring `noreply`), npm/PyPI metadata, patterns, and read-only SMTP checks. Trade-off: residential networks often block port 25, capping confidence at public-source signals.
- **Editorial high-contrast design system (`Newsreader` + `Inter` + `JetBrains Mono`)**: Prioritizes scannable tables, hoverable score tooltips, and prominent claims/evidence provenance without heavy UI dependencies. Trade-off: dense tables stack into cards on narrow mobile screens.
