# Reachout Data Format

Reachout loads a read-only JSON bundle (`data/seed.json`) compiled from a CSV file via `scripts/import-seed.ts`.

The repository ships with verified starter research in `data/startups_seed_verified_v2.csv` (with `data/startups_seed_verified.csv` kept as earlier baseline), generating `data/seed.json` and `data/import-rejects.json`. Only source-backed facts belong in the bundle—empty fields remain `null` or empty (`[]`), and unverified candidate rows are isolated in `data/import-rejects.json`.

## How to Swap In Your Own Researched Data

1. Edit `data/startups_seed_verified_v2.csv` or create `data/seed.csv` with the columns below (`scripts/import-seed.ts` checks `data/seed.csv`, then `data/startups_seed_verified_v2.csv`, then `data/startups_seed_verified.csv`).
2. Populate researched rows. Every startup and founder **must** include at least one valid `http://` or `https://` source URL.
3. Run:
   ```bash
   npm run import-seed
   # or specify custom paths:
   npx tsx scripts/import-seed.ts --input data/my-research.csv --out data/seed.json
   ```

## CSV Schema (`startups_seed_verified.csv` / `seed.csv`)

- Pipe-separated list columns (`techStack`, `founderPastCompanies`, `startupSourceUrls`, `founderSourceUrls`) use `|`.
- Multi-city columns (`city`) use `;` (the first city becomes `Startup.primaryCity` and all trimmed values are stored in `Startup.cities[]`).
- Wrap any field containing commas in double quotes.
- Blank optional scalar fields become `null` (never fabricated).

| Column | Required | Type / Format | Maps To |
| --- | --- | --- | --- |
| `startupId` | Yes | Unique slug | `Startup.id` |
| `name` | Yes | String | `Startup.name` |
| `domain` | No | Domain (`clueso.io`) or blank when unverified | `Startup.domain` |
| `oneLiner` | Yes | String | `Startup.oneLiner` |
| `sector` | Yes | String (e.g. `AI / Enterprise video`) | `Startup.sector` |
| `stage` | No | `preSeed \| seed \| seriesA \| seriesB \| seriesC+ \| growth` (case/space-insensitive; blank defaults to `"unknown"`) | `Startup.stage` |
| `city` | No | `;`-delimited cities (e.g. `Bengaluru; San Francisco`) or blank | `Startup.cities[]` & `primaryCity` |
| `foundedYear` | No | Integer (`1990`–`2030`) or blank | `Startup.foundedYear` |
| `fundingNote` | No | String or blank | `Startup.fundingNote` |
| `techStack` | No | `\|`-separated strings | `Startup.techStack[]` |
| `hiringSignal` | No | String or blank | `Startup.hiringSignal` |
| `whyInteresting` | No | String or blank | `Startup.whyInteresting` |
| `startupSourceUrls` | **Yes** | `\|`-separated `http(s)://` URLs (min 1) | `Startup.sourceUrls[]` |
| `founderId` | Yes | Unique slug | `Founder.id` |
| `founderName` | Yes | String | `Founder.name` |
| `founderTitle` | No | String (defaults to `"Co-founder"` with `titleIsFallback: true` only when multiple founders are known from sources) | `Founder.title` |
| `founderCollege` | No | String or blank | `Founder.college` |
| `founderPastCompanies` | No | `\|`-separated strings | `Founder.pastCompanies[]` |
| `founderBio` | No | String or blank | `Founder.bio` |
| `linkedinUrl` | No | `https://...` URL (link only, never scraped) or blank | `Founder.linkedinUrl` |
| `twitterUrl` | No | `https://...` URL or blank | `Founder.twitterUrl` |
| `email` | No | Valid email or blank (`null` unless sourced/verified) | `Founder.email` |
| `emailStatus` | Yes | `verified \| risky \| unknown` (forced to `unknown` if `emailEvidence` is empty) | `Founder.emailStatus` |
| `emailEvidence` | No | Verification/source evidence string or blank | `Founder.emailEvidence` |
| `founderSourceUrls` | **Yes** | `\|`-separated `http(s)://` URLs (min 1) | `Founder.sourceUrls[]` |
| `rowStatus` | No | `VERIFIED_FOUNDER_FACTS \| PARTIAL \| CANDIDATE_RESEARCH_FOUNDERS` | Controls import gating |
| `notes` | No | Free-form researcher note | Recorded in `data/import-rejects.json` when rejected |

## Validation & Rejection Rules (`scripts/import-seed.ts`)

- Both `StartupSchema` and `FounderSchema` from `lib/schemas.ts` are validated per row.
- Rows with `rowStatus = CANDIDATE_RESEARCH_FOUNDERS`, missing source URLs, invalid `http(s)` URLs, unknown stages, or duplicate `founderId`s are written to `data/import-rejects.json` with exact `rowNumber` and `reason` instead of entering `data/seed.json`.
- Missing optional founder attributes (`college`, `pastCompanies`, `bio`, `linkedinUrl`, `twitterUrl`, `email`, `founderTitle`) are tracked in `Founder.missingFields[]` and mark `Founder.profileCompleteness = "partial"`.
- Multiple founders sharing the same `startupId` are merged into one `Startup` record while preserving all `Founder` rows.
