import { describe, expect, it } from "vitest";
import { MATCH_WEIGHTS } from "@/config/weights";
import { rankFoundersForUser, scoreFounderMatch } from "@/lib/matching";
import type { Founder, Startup, UserProfile } from "@/lib/schemas";

const baseUser: UserProfile = {
  id: "u1",
  name: "Riya Sharma",
  email: "riya@example.com",
  city: "Bangalore",
  education: [{ college: "IIT Bombay", degree: "B.Tech", gradYear: 2023 }],
  skills: ["TypeScript", "PostgreSQL", "React"],
  interests: ["UPI reconciliation"],
  targetSectors: ["Fintech"],
  stagePreference: ["seed"],
  roles: [{ company: "Razorpay", title: "SWE", sector: "Fintech", years: 2 }],
};

const strongStartup: Startup = {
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
  techStack: ["TypeScript", "PostgreSQL", "React"],
  hiringSignal: "Hiring backend eng",
  whyInteresting: "Ledger infra",
  sourceUrls: ["https://example.com/startup-1"],
};

const strongFounder: Founder = {
  id: "f1",
  startupId: "s1",
  name: "Aarav Mehta",
  title: "Co-founder & CTO",
  titleIsFallback: false,
  college: "IIT Bombay",
  pastCompanies: ["Razorpay"],
  bio: "Built payments infra",
  linkedinUrl: "https://example.com/in/aarav",
  twitterUrl: null,
  email: "aarav@paygrid.example",
  emailStatus: "verified",
  emailConfidence: 0.9,
  emailEvidence: "Verified page",
  emailEvidenceItems: [],
  lastVerifiedAt: null,
  profileCompleteness: "complete",
  missingFields: [],
  sourceUrls: ["https://example.com/founder-1"],
};

const weakStartup: Startup = {
  ...strongStartup,
  id: "s2",
  name: "BioLeaf",
  sector: "Agritech",
  stage: "seriesB",
  city: "Chennai",
  primaryCity: "Chennai",
  cities: ["Chennai"],
  techStack: ["Django", "Elixir"],
  oneLiner: "Crop yield monitoring",
  sourceUrls: ["https://example.com/startup-2"],
};

const weakFounder: Founder = {
  ...strongFounder,
  id: "f2",
  startupId: "s2",
  college: "Anna University",
  pastCompanies: ["Zoho"],
  sourceUrls: ["https://example.com/founder-2"],
};

describe("explainable matching", () => {
  it("computes full weighted score and structured overlap facts for strong match", () => {
    const match = scoreFounderMatch(baseUser, strongFounder, strongStartup);

    expect(match.score).toBe(
      MATCH_WEIGHTS.college +
        MATCH_WEIGHTS.pastCompany +
        MATCH_WEIGHTS.skills +
        MATCH_WEIGHTS.sectorAndInterest +
        MATCH_WEIGHTS.city +
        MATCH_WEIGHTS.stage
    );
    expect(match.reasons.length).toBeGreaterThan(0);
    expect(match.reasons.length).toBeLessThanOrEqual(3);

    const types = match.overlapFacts.map((o) => o.type);
    expect(types).toContain("college");
    expect(types).toContain("pastCompany");
    expect(types).toContain("skill");
    expect(types).toContain("city");
    expect(types).toContain("stage");
    for (const fact of match.overlapFacts) {
      expect(fact.sourceUrl).toMatch(/^https?:\/\//);
    }
  });

  it("ranks stronger founder ahead of weaker founder and normalizes Bangalore/Bengaluru", () => {
    const ranked = rankFoundersForUser(
      baseUser,
      [weakFounder, strongFounder],
      [weakStartup, strongStartup]
    );
    expect(ranked[0].founder.id).toBe("f1");
    expect(ranked[0].match.score).toBeGreaterThan(ranked[1].match.score);
    expect(ranked[0].match.scoreBreakdown.city).toBe(MATCH_WEIGHTS.city);
  });

  it("matches same-city overlap if ANY user city matches ANY startup city and skips missing fields safely", () => {
    const multiCityStartup: Startup = {
      ...strongStartup,
      id: "s_multi",
      name: "Shamrock AI",
      city: "Shillong",
      primaryCity: "Shillong",
      cities: ["Shillong", "Hyderabad", "San Francisco"],
      techStack: [],
      stage: "seed",
    };
    const partialFounder: Founder = {
      ...strongFounder,
      id: "f_partial",
      startupId: "s_multi",
      title: "Co-founder",
      titleIsFallback: true,
      college: null,
      pastCompanies: [],
      bio: null,
      profileCompleteness: "partial",
      missingFields: ["founderTitle", "founderCollege", "founderPastCompanies"],
    };
    const userInHyderabad: UserProfile = {
      ...baseUser,
      city: "Pune; Hyderabad",
    };

    const match = scoreFounderMatch(userInHyderabad, partialFounder, multiCityStartup);
    expect(match.scoreBreakdown.city).toBe(MATCH_WEIGHTS.city);
    expect(match.scoreBreakdown.college).toBe(0);
    expect(match.scoreBreakdown.pastCompany).toBe(0);
    expect(match.scoreBreakdown.skills).toBe(0);
    expect(match.overlapFacts).toContainEqual({
      type: "city",
      userValue: "Hyderabad",
      founderValue: "Hyderabad",
      sourceUrl: multiCityStartup.sourceUrls[0],
    });
  });
});
