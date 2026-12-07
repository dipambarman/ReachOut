import { describe, expect, it } from "vitest";
import {
  checkClaims,
  runClaimsCheck,
  stripUnsupportedSentences,
} from "@/lib/claims-check";
import { generateVerifiedOutreachDraft } from "@/lib/email-generator";
import type { Founder, OverlapFact, Startup, UserProfile } from "@/lib/schemas";

const user: UserProfile = {
  id: "u1",
  name: "Riya Sharma",
  email: "riya@example.com",
  city: "Bengaluru",
  education: [{ college: "IIT Bombay", degree: "B.Tech", gradYear: 2023 }],
  skills: ["TypeScript", "PostgreSQL"],
  interests: ["UPI payments"],
  targetSectors: ["Fintech"],
  stagePreference: ["seed"],
  roles: [
    { company: "Razorpay", title: "Software Engineer", sector: "Fintech", years: 2 },
  ],
};

const startup: Startup = {
  id: "s1",
  name: "PayGrid India",
  domain: "paygrid.example",
  oneLiner: "UPI reconciliation for SMBs",
  sector: "Fintech",
  stage: "seed",
  city: "Bengaluru",
  primaryCity: "Bengaluru",
  cities: ["Bengaluru"],
  foundedYear: 2024,
  fundingNote: "Seed",
  techStack: ["TypeScript", "PostgreSQL"],
  hiringSignal: "Hiring founding backend engineer",
  whyInteresting: "Ledger infra",
  sourceUrls: ["https://example.com/startup-1"],
};

const founder: Founder = {
  id: "f1",
  startupId: "s1",
  name: "Aarav Mehta",
  title: "Co-founder & CTO",
  titleIsFallback: false,
  college: "IIT Bombay",
  pastCompanies: ["Razorpay"],
  bio: "Payments infra",
  linkedinUrl: "https://example.com/in/aarav",
  twitterUrl: null,
  email: "aarav@paygrid.example",
  emailStatus: "verified",
  emailConfidence: 0.9,
  emailEvidence: "Team page",
  emailEvidenceItems: [],
  lastVerifiedAt: null,
  profileCompleteness: "complete",
  missingFields: [],
  sourceUrls: ["https://example.com/founder-1"],
};

const overlaps: OverlapFact[] = [
  {
    type: "pastCompany",
    userValue: "Razorpay",
    founderValue: "Razorpay",
    sourceUrl: "https://example.com/founder-1",
  },
  {
    type: "college",
    userValue: "IIT Bombay",
    founderValue: "IIT Bombay",
    sourceUrl: "https://example.com/founder-1",
  },
];

describe("claims check and email generation", () => {
  it("generates an email under 120 words with 2 subjects and zero unsupported claims across all tones", async () => {
    for (const tone of ["concise", "warm", "direct"] as const) {
      const draft = await generateVerifiedOutreachDraft({
        user,
        founder,
        startup,
        tone,
        providerOverride: "template",
      });

      expect(draft.subjects).toHaveLength(2);
      expect(draft.wordCount).toBeLessThan(120);
      expect(draft.hasUnsupportedClaims).toBe(false);
      expect(draft.claimsMap.every((c) => c.supportedBy !== null)).toBe(true);
    }

    const poisoned = checkClaims(
      "Hi Aarav, I hope your week is going well at Google.",
      user,
      founder,
      startup,
      overlaps
    );
    expect(poisoned[0].supportedBy).toBeNull();

    const pureClientCheck = checkClaims(
      "Hi Aarav,\n\nI previously worked at Razorpay.\n\nBest,\nRiya Sharma",
      user,
      founder,
      startup
    );
    expect(pureClientCheck.every((c) => c.supportedBy !== null)).toBe(true);
  });

  it("flags fabricated contacts, unverified years, wrong titles, and unstored companies", () => {
    const editedBody = [
      "Hi Aarav,",
      "I previously worked at Razorpay, similar to your background at Razorpay.",
      "I was VP at Razorpay for 8 years.",
      "I also led growth at Stripe using Rust.",
      "Our mutual friend Vikram told me you grew revenue 10x.",
      "Best,",
      "Riya Sharma",
    ].join("\n\n");

    const claims = runClaimsCheck(editedBody, user, founder, startup, overlaps);
    const unsupported = claims.filter((c) => c.supportedBy === null);

    expect(unsupported).toHaveLength(3);
    expect(unsupported.map((u) => u.sentence).join(" ")).toContain("VP at Razorpay for 8 years");
    expect(unsupported.map((u) => u.sentence).join(" ")).toContain("Stripe");
    expect(unsupported.map((u) => u.sentence).join(" ")).toContain("mutual friend");

    const cleaned = stripUnsupportedSentences(claims);
    expect(cleaned).toContain("I previously worked at Razorpay");
    expect(cleaned).not.toContain("Stripe");
  });

  it("flags false overlap claims when founder does not actually share that company", () => {
    const nonOverlappingFounder: Founder = {
      ...founder,
      pastCompanies: ["Zoho"],
    };
    const body =
      "I previously worked at Razorpay, similar to your background at Razorpay.";
    const claims = runClaimsCheck(body, user, nonOverlappingFounder, startup, [
      overlaps[1], // only college overlap, no pastCompany overlap
    ]);
    expect(claims[0].supportedBy).toBeNull();
  });

  it("handles partial profiles without inventing missing fields or quoting unverified fallback titles", async () => {
    const partialStartup: Startup = {
      ...startup,
      id: "s_shamrock",
      name: "Shamrock AI",
      sector: "AI / Enterprise",
      city: "Shillong",
      primaryCity: "Shillong",
      cities: ["Shillong", "Hyderabad", "San Francisco"],
      techStack: [],
      hiringSignal: "Plans to expand engineering team, 70-80% of staff in India (per StartupFeed)",
    };
    const partialFounder: Founder = {
      ...founder,
      id: "f_sham_addanki",
      startupId: "s_shamrock",
      name: "Sarat Addanki",
      title: "Co-founder",
      titleIsFallback: true,
      college: null,
      pastCompanies: [],
      bio: null,
      linkedinUrl: null,
      twitterUrl: null,
      email: null,
      emailStatus: "unknown",
      emailConfidence: 0,
      emailEvidence: null,
      profileCompleteness: "partial",
      missingFields: ["founderTitle", "founderCollege", "founderPastCompanies"],
    };

    const draft = await generateVerifiedOutreachDraft({
      user,
      founder: partialFounder,
      startup: partialStartup,
      tone: "concise",
      providerOverride: "template",
    });

    expect(draft.hasUnsupportedClaims).toBe(false);
    expect(draft.body).not.toMatch(/\b(CEO|CTO)\b/i);

    const editedWithCto = "As CTO, you are scaling Shamrock AI in Bengaluru.";
    const editedClaims = runClaimsCheck(
      editedWithCto,
      user,
      partialFounder,
      partialStartup,
      []
    );
    expect(editedClaims[0].supportedBy).toBeNull();

    const editedFallbackTitle = "As Co-founder in Bengaluru, let's connect.";
    const fallbackClaims = runClaimsCheck(
      editedFallbackTitle,
      user,
      partialFounder,
      partialStartup,
      []
    );
    expect(fallbackClaims[0].supportedBy).toBeNull();
  });
});
