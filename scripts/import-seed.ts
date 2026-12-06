import fs from "node:fs";
import path from "node:path";
import {
  FounderSchema,
  HttpUrlSchema,
  SeedBundleSchema,
  StartupSchema,
  type Founder,
  type SeedBundle,
  type Startup,
  type StartupStage,
} from "../lib/schemas";

const STAGE_MAP: Record<string, StartupStage> = {
  preseed: "preSeed",
  seed: "seed",
  seriesa: "seriesA",
  seriesb: "seriesB",
  "seriesc+": "seriesC+",
  seriescplus: "seriesC+",
  seriesc: "seriesC+",
  growth: "growth",
};

export interface ImportReject {
  rowNumber: number;
  startupId: string | null;
  founderId: string | null;
  name: string;
  rowStatus: string | null;
  reason: string;
}

export interface ImportSeedResult {
  bundle: SeedBundle;
  rejected: ImportReject[];
  stats: {
    startupsImported: number;
    foundersImported: number;
    partialProfiles: number;
    rejectedRows: number;
  };
}

/**
 * Normalizes stage strings case- and spacing-insensitively.
 * Returns null for any unmapped value.
 */
export function normalizeStage(raw: string | undefined): StartupStage | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  return STAGE_MAP[key] ?? null;
}

/**
 * Splits a ";" delimited city field into trimmed cities[] and primaryCity.
 */
export function splitCities(raw: string | undefined): {
  cities: string[];
  primaryCity: string;
} {
  if (!raw) return { cities: [], primaryCity: "" };
  const cities = Array.from(
    new Set(
      raw
        .split(";")
        .map((c) => c.trim())
        .filter(Boolean)
    )
  );
  return {
    cities,
    primaryCity: cities[0] ?? "",
  };
}

function emptyToNull(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function splitPipeList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Minimal RFC-4180 CSV parser (handles quoted fields, escaped quotes, CRLF/LF).
 */
export function parseCsv(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let currentField = "";
  let currentRow: string[] = [];
  let inQuotes = false;

  const text = content.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) {
    throw new Error("CSV must include a header row and at least one data row.");
  }

  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((values, rowIndex) => {
    if (values.length !== headers.length) {
      throw new Error(
        `Row ${rowIndex + 2}: expected ${headers.length} columns, found ${values.length}.`
      );
    }
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = values[idx].trim();
    });
    return record;
  });
}

function getField(row: Record<string, string>, ...keys: string[]): string {
  for (const key of keys) {
    if (row[key] !== undefined) return row[key];
  }
  return "";
}

function validateUrls(urls: string[], label: string): string | null {
  for (const url of urls) {
    const parsed = HttpUrlSchema.safeParse(url);
    if (!parsed.success) {
      return `Invalid ${label} "${url}" (must be valid http:// or https:// URL)`;
    }
  }
  return null;
}

export function importSeedFromCsv(
  csvPath: string,
  outPath: string,
  options?: { rejectsOutPath?: string }
): ImportSeedResult {
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Input CSV not found: ${csvPath}`);
  }

  const csvContent = fs.readFileSync(csvPath, "utf8");
  const records = parseCsv(csvContent);

  // Detect startups known from sources to have multiple founders
  const founderCountByStartup = new Map<string, number>();
  const multiFounderTextByStartup = new Map<string, boolean>();
  for (const row of records) {
    const sid = getField(row, "startupId", "startup_id").trim();
    const rowStatus = getField(row, "rowStatus", "row_status").trim();
    const fname = getField(row, "founderName", "founder_name").trim();
    if (!sid || rowStatus === "CANDIDATE_RESEARCH_FOUNDERS") continue;
    if (fname) {
      founderCountByStartup.set(sid, (founderCountByStartup.get(sid) ?? 0) + 1);
    }
    const sourcedText = [
      getField(row, "whyInteresting", "why_interesting"),
      getField(row, "fundingNote", "funding_note"),
      getField(row, "oneLiner", "one_liner"),
    ].join(" ");
    if (/\bfounders\b|\bco-?founded\b/i.test(sourcedText)) {
      multiFounderTextByStartup.set(sid, true);
    }
  }

  const startupMap = new Map<string, Startup>();
  const founders: Founder[] = [];
  const seenFounderIds = new Set<string>();
  const rejected: ImportReject[] = [];

  const rejectsPath =
    options?.rejectsOutPath ??
    path.join(path.dirname(outPath), "import-rejects.json");

  records.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const startupId = getField(row, "startupId", "startup_id").trim();
    const startupName = getField(row, "name", "startup_name").trim();
    const domain = getField(row, "domain").trim();
    const founderId = getField(row, "founderId", "founder_id").trim();
    const founderName = getField(row, "founderName", "founder_name").trim();
    const rowStatusRaw = getField(row, "rowStatus", "row_status").trim();
    const rowStatus = rowStatusRaw || "VERIFIED_FOUNDER_FACTS";
    const rowNotes = emptyToNull(getField(row, "notes"));

    const displayName =
      [startupName || startupId, founderName || founderId]
        .filter(Boolean)
        .join(" / ") || `Row ${rowNumber}`;

    const rejectRow = (reason: string) => {
      rejected.push({
        rowNumber,
        startupId: startupId || null,
        founderId: founderId || null,
        name: displayName,
        rowStatus: rowStatusRaw || null,
        reason,
      });
    };

    if (rowStatus === "CANDIDATE_RESEARCH_FOUNDERS") {
      rejectRow(
        rowNotes
          ? `CANDIDATE_RESEARCH_FOUNDERS: ${rowNotes}`
          : "rowStatus is CANDIDATE_RESEARCH_FOUNDERS"
      );
      return;
    }

    if (
      rowStatus !== "VERIFIED_FOUNDER_FACTS" &&
      rowStatus !== "PARTIAL"
    ) {
      rejectRow(`Unsupported rowStatus "${rowStatus}"`);
      return;
    }

    if (!startupId || !startupName) {
      rejectRow("Missing required startupId or name");
      return;
    }
    if (!founderId || !founderName) {
      rejectRow("Missing required founderId or founderName");
      return;
    }

    const startupSourceUrls = splitPipeList(
      getField(row, "startupSourceUrls", "startup_source_urls", "source_url")
    );
    const founderSourceUrls = splitPipeList(
      getField(row, "founderSourceUrls", "founder_source_urls", "source_url")
    );

    if (startupSourceUrls.length === 0) {
      rejectRow("Missing startupSourceUrls (at least one sourceUrl required)");
      return;
    }
    if (founderSourceUrls.length === 0) {
      rejectRow("Missing founderSourceUrls (at least one sourceUrl required)");
      return;
    }

    const startupUrlErr = validateUrls(startupSourceUrls, "startupSourceUrl");
    if (startupUrlErr) {
      rejectRow(startupUrlErr);
      return;
    }
    const founderUrlErr = validateUrls(founderSourceUrls, "founderSourceUrl");
    if (founderUrlErr) {
      rejectRow(founderUrlErr);
      return;
    }

    const rawStage = getField(row, "stage").trim();
    const stage: StartupStage = rawStage
      ? (normalizeStage(rawStage) ??
        (() => {
          rejectRow(
            `Unknown stage "${rawStage}" (expected preSeed, seed, seriesA, seriesB, seriesC+, or growth)`
          );
          return "unknown" as StartupStage;
        })())
      : "unknown";
    if (rawStage && !normalizeStage(rawStage)) {
      return;
    }

    const { cities, primaryCity } = splitCities(getField(row, "city"));

    const rawYear = getField(row, "foundedYear", "founded_year").trim();
    let foundedYear: number | null = null;
    if (rawYear) {
      const parsedYear = Number(rawYear);
      if (
        !Number.isInteger(parsedYear) ||
        parsedYear < 1990 ||
        parsedYear > 2035
      ) {
        rejectRow(`Invalid foundedYear "${rawYear}"`);
        return;
      }
      foundedYear = parsedYear;
    }

    const techStack = splitPipeList(getField(row, "techStack", "tech_stack"));

    if (!startupMap.has(startupId)) {
      const startupCandidate = {
        id: startupId,
        name: startupName,
        domain,
        oneLiner: getField(row, "oneLiner", "one_liner").trim(),
        sector: getField(row, "sector").trim(),
        stage,
        city: primaryCity,
        primaryCity,
        cities,
        foundedYear,
        fundingNote: emptyToNull(getField(row, "fundingNote", "funding_note")),
        techStack,
        hiringSignal: emptyToNull(getField(row, "hiringSignal", "hiring_signal")),
        whyInteresting: emptyToNull(
          getField(row, "whyInteresting", "why_interesting")
        ),
        sourceUrls: startupSourceUrls,
      };

      const startupResult = StartupSchema.safeParse(startupCandidate);
      if (!startupResult.success) {
        rejectRow(
          `Startup validation error: ${startupResult.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ")}`
        );
        return;
      }
      startupMap.set(startupId, startupResult.data);
    }

    if (seenFounderIds.has(founderId)) {
      rejectRow(`Duplicate founderId "${founderId}"`);
      return;
    }

    const rawTitle = emptyToNull(getField(row, "founderTitle", "founder_title"));
    const isMultiFounderStartup =
      (founderCountByStartup.get(startupId) ?? 0) >= 2 ||
      Boolean(multiFounderTextByStartup.get(startupId));

    let title: string | null = rawTitle;
    let titleIsFallback = false;
    if (!title && isMultiFounderStartup) {
      title = "Co-founder";
      titleIsFallback = true;
    }

    const college = emptyToNull(
      getField(row, "founderCollege", "founder_college")
    );
    const pastCompanies = splitPipeList(
      getField(row, "founderPastCompanies", "founder_past_companies")
    );
    const bio = emptyToNull(getField(row, "founderBio", "founder_bio"));
    const linkedinUrl = emptyToNull(getField(row, "linkedinUrl", "linkedin_url"));
    const twitterUrl = emptyToNull(getField(row, "twitterUrl", "twitter_url"));
    const email = emptyToNull(getField(row, "email"));

    const emailEvidence = emptyToNull(
      getField(row, "emailEvidence", "email_evidence")
    );
    const rawEmailStatus = getField(row, "emailStatus", "email_status")
      .trim()
      .toLowerCase();

    // Hard rule: emailStatus must stay "unknown" unless emailEvidence is present.
    const emailStatus: "verified" | "risky" | "unknown" =
      emailEvidence && (rawEmailStatus === "verified" || rawEmailStatus === "risky")
        ? rawEmailStatus
        : "unknown";

    const rawConfidence = getField(row, "emailConfidence", "email_confidence").trim();
    const defaultConfidence =
      emailStatus === "verified" ? 0.85 : emailStatus === "risky" ? 0.45 : 0;
    const emailConfidence =
      emailEvidence && rawConfidence !== "" && !Number.isNaN(Number(rawConfidence))
        ? Math.max(0, Math.min(1, Number(rawConfidence)))
        : defaultConfidence;

    const emailEvidenceItems = emailEvidence
      ? [
          {
            source: founderSourceUrls[0] || "seed-csv",
            method: "seedImport",
            detail: emailEvidence,
            contribution: emailConfidence,
          },
        ]
      : [];

    const missingFields: string[] = [];
    if (rowStatus === "PARTIAL") {
      if (!title || titleIsFallback) missingFields.push("founderTitle");
      if (!college) missingFields.push("founderCollege");
      if (pastCompanies.length === 0) missingFields.push("founderPastCompanies");
      if (!bio) missingFields.push("founderBio");
      if (techStack.length === 0) missingFields.push("techStack");
      if (!linkedinUrl) missingFields.push("linkedinUrl");
      if (!twitterUrl) missingFields.push("twitterUrl");
      if (!email) missingFields.push("email");
    }

    const founderCandidate = {
      id: founderId,
      startupId,
      name: founderName,
      title,
      titleIsFallback,
      college,
      pastCompanies,
      bio,
      linkedinUrl,
      twitterUrl,
      email,
      emailStatus,
      emailConfidence,
      emailEvidence,
      emailEvidenceItems,
      lastVerifiedAt: null,
      profileCompleteness: rowStatus === "PARTIAL" ? "partial" : "complete",
      missingFields,
      sourceUrls: founderSourceUrls,
    };

    const founderResult = FounderSchema.safeParse(founderCandidate);
    if (!founderResult.success) {
      rejectRow(
        `Founder validation error: ${founderResult.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")}`
      );
      return;
    }

    seenFounderIds.add(founderId);
    founders.push(founderResult.data);
  });

  // Always write rejects file
  fs.mkdirSync(path.dirname(rejectsPath), { recursive: true });
  fs.writeFileSync(
    rejectsPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceCsv: path.basename(csvPath),
        rejectedCount: rejected.length,
        rejected,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  const startups = Array.from(startupMap.values());
  if (startups.length === 0 || founders.length === 0) {
    throw new Error(
      `Seed import failed: 0 valid records remained (${rejected.length} rejected):\n- ${rejected
        .map((r) => `Row ${r.rowNumber} (${r.name}): ${r.reason}`)
        .join("\n- ")}`
    );
  }

  const isSampleData =
    path.basename(csvPath).includes("sample") ||
    startups.every((s) => s.name.includes("[SAMPLE]"));

  const bundle = SeedBundleSchema.parse({
    generatedAt: new Date().toISOString(),
    isSampleData,
    startups,
    founders,
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2) + "\n", "utf8");

  const partialProfiles = founders.filter(
    (f) => f.profileCompleteness === "partial"
  ).length;

  return {
    bundle,
    rejected,
    stats: {
      startupsImported: startups.length,
      foundersImported: founders.length,
      partialProfiles,
      rejectedRows: rejected.length,
    },
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const outIdx = args.indexOf("--out");

  const defaultCandidates = [
    path.resolve("data/seed.csv"),
    path.resolve("data/startups_seed_verified_v2.csv"),
    path.resolve("data/startups_seed_verified.csv"),
    path.resolve("data/seed.sample.csv"),
  ];
  const defaultInput =
    defaultCandidates.find((p) => fs.existsSync(p)) ?? defaultCandidates[1];

  const csvPath =
    inputIdx >= 0 && args[inputIdx + 1]
      ? path.resolve(args[inputIdx + 1])
      : defaultInput;
  const outPath =
    outIdx >= 0 && args[outIdx + 1]
      ? path.resolve(args[outIdx + 1])
      : path.resolve("data/seed.json");
  const rejectsPath = path.join(path.dirname(outPath), "import-rejects.json");

  try {
    const result = importSeedFromCsv(csvPath, outPath, {
      rejectsOutPath: rejectsPath,
    });
    console.log(
      [
        `Seed import complete (${path.relative(process.cwd(), csvPath)} -> ${path.relative(process.cwd(), outPath)})`,
        `  Startups imported : ${result.stats.startupsImported}`,
        `  Founders imported : ${result.stats.foundersImported}`,
        `  Partial profiles  : ${result.stats.partialProfiles}`,
        `  Rejected rows     : ${result.stats.rejectedRows} -> ${path.relative(process.cwd(), rejectsPath)}`,
      ].join("\n")
    );
    if (result.rejected.length > 0) {
      console.log("\nRejected rows:");
      console.table(
        result.rejected.map((r) => ({
          row: r.rowNumber,
          name: r.name,
          reason: r.reason,
        }))
      );
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
