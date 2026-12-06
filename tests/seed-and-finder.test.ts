import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifySmtpReply,
  generateEmailPatterns,
  inferPatternFromLocalPart,
  isIgnoredEmail,
  splitNameParts,
} from "@/scripts/find-emails";
import {
  importSeedFromCsv,
  normalizeStage,
  splitCities,
} from "@/scripts/import-seed";

const HEADER_COLS = [
  "startupId",
  "name",
  "domain",
  "oneLiner",
  "sector",
  "stage",
  "city",
  "foundedYear",
  "fundingNote",
  "techStack",
  "hiringSignal",
  "whyInteresting",
  "startupSourceUrls",
  "founderId",
  "founderName",
  "founderTitle",
  "founderCollege",
  "founderPastCompanies",
  "founderBio",
  "linkedinUrl",
  "twitterUrl",
  "email",
  "emailStatus",
  "emailEvidence",
  "founderSourceUrls",
  "rowStatus",
  "notes",
] as const;

const CAMEL_HEADERS = HEADER_COLS.join(",");

function csvRow(fields: Partial<Record<(typeof HEADER_COLS)[number], string>>): string {
  return HEADER_COLS.map((col) => {
    const val = fields[col] ?? "";
    return val.includes(",") || val.includes('"') || val.includes("\n")
      ? `"${val.replace(/"/g, '""')}"`
      : val;
  }).join(",");
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "reachout-seed-"));
}

describe("seed import & multi-source email discovery helpers", () => {
  it("normalizes startup stages case/spacing-insensitively and returns null for unknown values", () => {
    expect(normalizeStage("preSeed")).toBe("preSeed");
    expect(normalizeStage("Pre-Seed")).toBe("preSeed");
    expect(normalizeStage("Pre Seed")).toBe("preSeed");
    expect(normalizeStage("Seed")).toBe("seed");
    expect(normalizeStage("Series A")).toBe("seriesA");
    expect(normalizeStage("series_a")).toBe("seriesA");
    expect(normalizeStage("SERIES B")).toBe("seriesB");
    expect(normalizeStage("Series C+")).toBe("seriesC+");
    expect(normalizeStage("series c")).toBe("seriesC+");
    expect(normalizeStage("growth")).toBe("growth");
    expect(normalizeStage("IPO")).toBeNull();
    expect(normalizeStage("")).toBeNull();
  });

  it("splits multi-city strings on ';' into trimmed cities[] and primaryCity", () => {
    expect(splitCities("Bengaluru; San Francisco")).toEqual({
      cities: ["Bengaluru", "San Francisco"],
      primaryCity: "Bengaluru",
    });
    expect(splitCities("Shillong; Hyderabad; San Francisco; Shillong")).toEqual({
      cities: ["Shillong", "Hyderabad", "San Francisco"],
      primaryCity: "Shillong",
    });
    expect(splitCities("")).toEqual({
      cities: [],
      primaryCity: "",
    });
  });

  it("rejects candidate rows, missing domains/sourceUrls, invalid URLs, and unknown stages into import-rejects.json", () => {
    const tmpDir = makeTempDir();
    const csvPath = path.join(tmpDir, "mixed.csv");
    const outPath = path.join(tmpDir, "seed.json");
    const rejectsPath = path.join(tmpDir, "import-rejects.json");

    fs.writeFileSync(
      csvPath,
      [
        CAMEL_HEADERS,
        csvRow({
          startupId: "s1",
          name: "Clueso",
          domain: "clueso.io",
          oneLiner: "Video platform",
          sector: "AI",
          stage: "Series A",
          city: "Bengaluru; San Francisco",
          foundedYear: "2023",
          fundingNote: "$10M",
          techStack: "TypeScript|Python",
          startupSourceUrls: "https://clueso.io/about",
          founderId: "f1",
          founderName: "Prajwal Prakash",
          founderTitle: "CTO",
          founderCollege: "IIT Madras",
          founderPastCompanies: "Desklamp",
          founderBio: "Co-founder",
          emailStatus: "verified",
          founderSourceUrls: "https://clueso.io/team",
          rowStatus: "VERIFIED_FOUNDER_FACTS",
        }),
        csvRow({
          startupId: "s_cand",
          name: "mistEO",
          oneLiner: "AI startup",
          sector: "AI",
          stage: "Seed",
          fundingNote: "$1.9M",
          startupSourceUrls: "https://inc42.com/post",
          rowStatus: "CANDIDATE_RESEARCH_FOUNDERS",
          notes: "Needs founder research",
        }),
        csvRow({
          startupId: "s_badurl",
          name: "BadUrlCo",
          domain: "bad.example",
          oneLiner: "Bad URL",
          sector: "Fintech",
          stage: "Seed",
          city: "Bengaluru",
          foundedYear: "2024",
          startupSourceUrls: "ftp://bad.example/post",
          founderId: "f_badurl",
          founderName: "Founder A",
          founderTitle: "CEO",
          emailStatus: "unknown",
          founderSourceUrls: "https://bad.example/founder",
          rowStatus: "VERIFIED_FOUNDER_FACTS",
        }),
        csvRow({
          startupId: "s_badstage",
          name: "BadStageCo",
          domain: "stage.example",
          oneLiner: "Bad stage",
          sector: "Fintech",
          stage: "Series Z",
          city: "Bengaluru",
          foundedYear: "2024",
          startupSourceUrls: "https://stage.example/post",
          founderId: "f_badstage",
          founderName: "Founder B",
          founderTitle: "CEO",
          emailStatus: "unknown",
          founderSourceUrls: "https://stage.example/founder",
          rowStatus: "VERIFIED_FOUNDER_FACTS",
        }),
        csvRow({
          startupId: "s_nosrc",
          name: "NoSrcCo",
          domain: "nosrc.example",
          oneLiner: "No founder source",
          sector: "Fintech",
          stage: "Seed",
          city: "Bengaluru",
          foundedYear: "2024",
          startupSourceUrls: "https://nosrc.example/post",
          founderId: "f_nosrc",
          founderName: "Founder C",
          founderTitle: "CEO",
          emailStatus: "unknown",
          rowStatus: "PARTIAL",
        }),
      ].join("\n"),
      "utf8"
    );

    const result = importSeedFromCsv(csvPath, outPath, { rejectsOutPath: rejectsPath });

    expect(result.stats.startupsImported).toBe(1);
    expect(result.stats.foundersImported).toBe(1);
    expect(result.stats.rejectedRows).toBe(4);

    // emailStatus stays "unknown" because emailEvidence is empty
    expect(result.bundle.founders[0].emailStatus).toBe("unknown");
    expect(result.bundle.founders[0].linkedinUrl).toBeNull();
    expect(result.bundle.startups[0].cities).toEqual(["Bengaluru", "San Francisco"]);
    expect(result.bundle.startups[0].primaryCity).toBe("Bengaluru");

    const rejectsJson = JSON.parse(fs.readFileSync(rejectsPath, "utf8"));
    expect(rejectsJson.rejectedCount).toBe(4);
    expect(rejectsJson.rejected.map((r: { reason: string }) => r.reason).join(" | ")).toMatch(
      /CANDIDATE_RESEARCH_FOUNDERS.*ftp:\/\/bad\.example.*Unknown stage.*Missing founderSourceUrls/i
    );

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sets Co-founder fallback title with titleIsFallback=true only on multi-founder startups", () => {
    const tmpDir = makeTempDir();
    const csvPath = path.join(tmpDir, "titles.csv");
    const outPath = path.join(tmpDir, "seed.json");

    fs.writeFileSync(
      csvPath,
      [
        CAMEL_HEADERS,
        csvRow({
          startupId: "s_multi",
          name: "Shamrock AI",
          domain: "shamrockus.ai",
          oneLiner: "Agentic assurance",
          sector: "AI",
          stage: "Seed",
          city: "Shillong; Hyderabad",
          foundedYear: "2026",
          startupSourceUrls: "https://shamrockus.ai/news",
          founderId: "f_m1",
          founderName: "Sarat Addanki",
          emailStatus: "unknown",
          founderSourceUrls: "https://shamrockus.ai/team",
          rowStatus: "PARTIAL",
        }),
        csvRow({
          startupId: "s_multi",
          name: "Shamrock AI",
          domain: "shamrockus.ai",
          oneLiner: "Agentic assurance",
          sector: "AI",
          stage: "Seed",
          city: "Shillong; Hyderabad",
          foundedYear: "2026",
          startupSourceUrls: "https://shamrockus.ai/news",
          founderId: "f_m2",
          founderName: "Michael Gallagher",
          emailStatus: "unknown",
          founderSourceUrls: "https://shamrockus.ai/team",
          rowStatus: "PARTIAL",
        }),
        csvRow({
          startupId: "s_solo",
          name: "SoloCo",
          domain: "solo.example",
          oneLiner: "Solo tool",
          sector: "B2B SaaS",
          stage: "Seed",
          city: "Pune",
          foundedYear: "2025",
          startupSourceUrls: "https://solo.example/about",
          founderId: "f_s1",
          founderName: "Ananya Sen",
          emailStatus: "unknown",
          founderSourceUrls: "https://solo.example/founder",
          rowStatus: "PARTIAL",
        }),
        csvRow({
          startupId: "s_tattvam",
          name: "Tattvam AI",
          oneLiner: "Chip design AI",
          sector: "Deeptech",
          startupSourceUrls: "https://tattvam.example/post",
          founderId: "f_tattvam_1",
          founderName: "Bragadeesh Suresh Babu",
          founderCollege: "IIT Madras",
          emailStatus: "unknown",
          founderSourceUrls: "https://tattvam.example/post",
          rowStatus: "VERIFIED_FOUNDER_FACTS",
        }),
        csvRow({
          startupId: "s_tattvam",
          name: "Tattvam AI",
          oneLiner: "Chip design AI",
          sector: "Deeptech",
          startupSourceUrls: "https://tattvam.example/post",
          founderId: "f_tattvam_2",
          founderName: "Lannan Jiang",
          emailStatus: "unknown",
          founderSourceUrls: "https://tattvam.example/post",
          rowStatus: "PARTIAL",
        }),
      ].join("\n"),
      "utf8"
    );

    const result = importSeedFromCsv(csvPath, outPath);
    // Dedupe check: 3 startups (Shamrock, SoloCo, Tattvam AI), 5 founders
    expect(result.bundle.startups).toHaveLength(3);
    expect(result.bundle.founders).toHaveLength(5);

    const m1 = result.bundle.founders.find((f) => f.id === "f_m1");
    const m2 = result.bundle.founders.find((f) => f.id === "f_m2");
    const s1 = result.bundle.founders.find((f) => f.id === "f_s1");
    const t1 = result.bundle.founders.find((f) => f.id === "f_tattvam_1");
    const tattvam = result.bundle.startups.find((s) => s.id === "s_tattvam");

    expect(tattvam?.domain).toBe("");
    expect(tattvam?.stage).toBe("unknown");
    expect(tattvam?.cities).toEqual([]);
    expect(t1?.title).toBe("Co-founder");
    expect(t1?.titleIsFallback).toBe(true);

    expect(m1?.title).toBe("Co-founder");
    expect(m1?.titleIsFallback).toBe(true);
    expect(m1?.profileCompleteness).toBe("partial");
    expect(m1?.missingFields).toContain("founderTitle");

    expect(m2?.title).toBe("Co-founder");
    expect(m2?.titleIsFallback).toBe(true);

    expect(s1?.title).toBeNull();
    expect(s1?.titleIsFallback).toBe(false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("throws when ALL CSV rows lack startup_source_urls or founder_source_urls", () => {
    const tmpDir = makeTempDir();
    const csvPath = path.join(tmpDir, "bad.csv");
    const outPath = path.join(tmpDir, "seed.json");

    fs.writeFileSync(
      csvPath,
      [
        "startup_id,startup_name,domain,one_liner,sector,stage,city,founded_year,funding_note,tech_stack,hiring_signal,why_interesting,startup_source_urls,founder_id,founder_name,founder_title,founder_college,founder_past_companies,founder_bio,linkedin_url,twitter_url,email,email_status,email_confidence,email_evidence,founder_source_urls",
        "s1,BadStartup,bad.example,One liner,Fintech,seed,Bengaluru,2024,,TypeScript,,,,f1,Founder,CTO,,,,,,unknown,0.1,,,",
      ].join("\n"),
      "utf8"
    );

    expect(() => importSeedFromCsv(csvPath, outPath)).toThrow(/sourceUrl/i);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("generates first@, first.last@, firstl@, f.last@ candidates and infers patterns", () => {
    const patterns = generateEmailPatterns(
      "[SAMPLE] Aarav Mehta",
      "paygrid.example"
    );
    expect(patterns.map((p) => p.address)).toEqual([
      "aarav@paygrid.example",
      "aarav.mehta@paygrid.example",
      "aaravm@paygrid.example",
      "a.mehta@paygrid.example",
    ]);
    expect(inferPatternFromLocalPart("anita.rao")).toBe("first.last");
    expect(inferPatternFromLocalPart("a.rao")).toBe("f.last");
    expect(isIgnoredEmail("12345+aarav@users.noreply.github.com")).toBe(true);
    expect(isIgnoredEmail("privacy@clueso.io")).toBe(true);
    expect(isIgnoredEmail("partnerships@soket.ai")).toBe(true);
    expect(isIgnoredEmail("anuraag@shamrockus.ai")).toBe(false);
    expect(isIgnoredEmail("aarav@paygrid.example")).toBe(false);
  });

  it("extracts parenthetical nickname aliases and separates SMTP policy blocks from user rejections", () => {
    const parsed = splitNameParts("Michael (Mick) Gallagher");
    expect(parsed.first).toBe("michael");
    expect(parsed.last).toBe("gallagher");
    expect(parsed.aliases).toEqual(["mick"]);

    const patterns = generateEmailPatterns("Michael (Mick) Gallagher", "shamrockus.ai");
    expect(patterns.map((p) => p.address)).toContain("mick@shamrockus.ai");
    expect(patterns.map((p) => p.address)).toContain("michael@shamrockus.ai");

    expect(
      classifySmtpReply(
        550,
        "550 5.7.1 Service unavailable, Client host [1.2.3.4] blocked using Spamhaus"
      )
    ).toBe("policy_blocked");
    expect(
      classifySmtpReply(
        550,
        "550 5.1.1 https://support.google.com/mail/?p=NoSuchUser - gsmtp"
      )
    ).toBe("user_rejected");
    expect(classifySmtpReply(250, "250 2.1.5 OK - gsmtp")).toBe("accepted");
  });
});
