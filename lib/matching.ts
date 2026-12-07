import {
  CITY_ALIASES,
  COLLEGE_TIERS,
  COMPANY_SECTORS,
  MATCH_WEIGHTS,
} from "@/config/weights";
import type {
  Founder,
  Match,
  OverlapFact,
  Startup,
  UserProfile,
} from "@/lib/schemas";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeCity(city: string): string {
  const key = normalize(city);
  return CITY_ALIASES[key] ?? key;
}

function getCollegeTier(college: string): string | null {
  const key = normalize(college);
  if (!key) return null;
  if (COLLEGE_TIERS[key]) return COLLEGE_TIERS[key];
  if (key.startsWith("iit ")) return "IIT";
  if (key.startsWith("nit ")) return "NIT";
  if (key.startsWith("iim ")) return "IIM";
  if (key.startsWith("iiit ")) return "Tier1-Eng";
  return null;
}

function getCompanySector(company: string, explicitSector?: string): string {
  if (explicitSector?.trim()) return normalize(explicitSector);
  return normalize(COMPANY_SECTORS[normalize(company)] ?? "");
}

function scoreCollege(
  user: UserProfile,
  founder: Founder,
  overlapFacts: OverlapFact[],
  reasons: string[]
): number {
  const founderCollege = (founder.college ?? "").trim();
  if (!founderCollege) return 0;

  const founderNorm = normalize(founderCollege);
  const founderTier = getCollegeTier(founderCollege);
  const founderSource = founder.sourceUrls[0];

  for (const ed of user.education) {
    const userCollege = ed.college.trim();
    if (!userCollege) continue;
    if (normalize(userCollege) === founderNorm) {
      overlapFacts.push({
        type: "college",
        userValue: userCollege,
        founderValue: founderCollege,
        sourceUrl: founderSource,
      });
      reasons.push(`Same college: ${founderCollege}`);
      return MATCH_WEIGHTS.college;
    }
  }

  if (founderTier) {
    for (const ed of user.education) {
      const userCollege = ed.college.trim();
      if (!userCollege) continue;
      if (getCollegeTier(userCollege) === founderTier) {
        overlapFacts.push({
          type: "college",
          userValue: userCollege,
          founderValue: founderCollege,
          sourceUrl: founderSource,
        });
        reasons.push(`Same ${founderTier} alumni tier (${userCollege} / ${founderCollege})`);
        return Math.round(MATCH_WEIGHTS.college * 0.65);
      }
    }
  }

  return 0;
}

function scorePastCompany(
  user: UserProfile,
  founder: Founder,
  overlapFacts: OverlapFact[],
  reasons: string[]
): number {
  if (founder.pastCompanies.length === 0 || user.roles.length === 0) return 0;
  const founderSource = founder.sourceUrls[0];

  // Exact shared company check first
  for (const role of user.roles) {
    const userCompany = role.company.trim();
    if (!userCompany) continue;
    const matchCompany = founder.pastCompanies.find(
      (fc) => normalize(fc) === normalize(userCompany)
    );
    if (matchCompany) {
      overlapFacts.push({
        type: "pastCompany",
        userValue: userCompany,
        founderValue: matchCompany,
        sourceUrl: founderSource,
      });
      reasons.push(`Shared past company: ${matchCompany}`);
      return MATCH_WEIGHTS.pastCompany;
    }
  }

  // Same-sector past company check
  for (const role of user.roles) {
    const userCompany = role.company.trim();
    if (!userCompany) continue;
    const userSector = getCompanySector(userCompany, role.sector);
    if (!userSector) continue;
    for (const fc of founder.pastCompanies) {
      const founderSector = getCompanySector(fc);
      if (founderSector && founderSector === userSector) {
        overlapFacts.push({
          type: "pastCompany",
          userValue: `${userCompany} (${role.sector || userSector})`,
          founderValue: fc,
          sourceUrl: founderSource,
        });
        reasons.push(`Same-sector background: ${userCompany} & ${fc}`);
        return Math.round(MATCH_WEIGHTS.pastCompany * 0.6);
      }
    }
  }

  return 0;
}

function scoreSkills(
  user: UserProfile,
  startup: Startup,
  overlapFacts: OverlapFact[],
  reasons: string[]
): number {
  if (user.skills.length === 0 || startup.techStack.length === 0) return 0;
  const startupSource = startup.sourceUrls[0];

  const userSkillMap = new Map(
    user.skills.map((s) => [normalize(s), s.trim()])
  );
  const matchedPairs: { userValue: string; founderValue: string }[] = [];

  for (const tech of startup.techStack) {
    const userMatch = userSkillMap.get(normalize(tech));
    if (userMatch) {
      matchedPairs.push({ userValue: userMatch, founderValue: tech });
    }
  }

  if (matchedPairs.length === 0) return 0;

  for (const pair of matchedPairs.slice(0, 3)) {
    overlapFacts.push({
      type: "skill",
      userValue: pair.userValue,
      founderValue: pair.founderValue,
      sourceUrl: startupSource,
    });
  }

  const ratio = Math.min(
    1,
    matchedPairs.length / Math.min(3, startup.techStack.length)
  );
  reasons.push(
    `Stack overlap: ${matchedPairs.map((p) => p.founderValue).slice(0, 3).join(", ")}`
  );
  return Math.round(MATCH_WEIGHTS.skills * ratio);
}

function tokenJaccard(a: string[], bText: string): number {
  const tokensA = new Set(
    a
      .flatMap((item) => normalize(item).split(/[^a-z0-9]+/))
      .filter((t) => t.length >= 3)
  );
  const tokensB = new Set(
    normalize(bText)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3)
  );
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let hits = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) hits++;
  }
  return hits / Math.min(tokensA.size, 4);
}

const SECTOR_ALIAS_KEYWORDS: Record<string, string[]> = {
  deeptech: ["deeptech", "deep tech", "semiconductor", "defence", "maritime", "foundation models"],
  semiconductors: ["semiconductor", "chip design", "silicon"],
  "defence / maritime ai": ["defence", "defense", "maritime"],
  "ai infra / foundation models": ["foundation models", "ai / enterprise", "enterprise video", "developer tools"],
  robotics: ["robotics"],
  "consumer hardware": ["consumer hardware", "hardware"],
};

function matchesSector(userSector: string, startupSector: string): boolean {
  const uNorm = normalize(userSector);
  const sNorm = normalize(startupSector);
  if (!uNorm || !sNorm) return false;
  if (uNorm === sNorm || sNorm.includes(uNorm) || uNorm.includes(sNorm)) {
    return true;
  }
  const aliases = SECTOR_ALIAS_KEYWORDS[uNorm];
  if (aliases && aliases.some((kw) => sNorm.includes(kw))) {
    return true;
  }
  const sAliases = SECTOR_ALIAS_KEYWORDS[sNorm];
  if (sAliases && sAliases.some((kw) => uNorm.includes(kw))) {
    return true;
  }
  return false;
}

function scoreSectorAndInterest(
  user: UserProfile,
  startup: Startup,
  overlapFacts: OverlapFact[],
  reasons: string[]
): number {
  const startupSource = startup.sourceUrls[0];
  let score = 0;

  const matchedSector = user.targetSectors.find((s) =>
    matchesSector(s, startup.sector)
  );

  if (matchedSector) {
    overlapFacts.push({
      type: "sector",
      userValue: matchedSector,
      founderValue: startup.sector,
      sourceUrl: startupSource,
    });
    reasons.push(`Target sector match: ${startup.sector}`);
    score += Math.round(MATCH_WEIGHTS.sectorAndInterest * 0.7);
  }

  const startupCorpus = `${startup.sector} ${startup.oneLiner} ${startup.whyInteresting ?? ""}`;
  const interestScore = tokenJaccard(user.interests, startupCorpus);
  if (interestScore > 0) {
    const bonus = Math.min(
      Math.round(MATCH_WEIGHTS.sectorAndInterest * 0.3),
      Math.round(MATCH_WEIGHTS.sectorAndInterest * 0.3 * interestScore)
    );
    score += Math.max(2, bonus);
    if (!matchedSector) {
      overlapFacts.push({
        type: "sector",
        userValue: user.interests.slice(0, 2).join(", "),
        founderValue: startup.sector,
        sourceUrl: startupSource,
      });
      reasons.push(`Interest alignment with ${startup.name}'s focus`);
    }
  }

  return Math.min(MATCH_WEIGHTS.sectorAndInterest, score);
}

function extractCityList(raw: string): string[] {
  return raw
    .split(/[;,]/)
    .map((c) => c.trim())
    .filter(Boolean);
}

function scoreCity(
  user: UserProfile,
  startup: Startup,
  overlapFacts: OverlapFact[],
  reasons: string[]
): number {
  const userCities = extractCityList(user.city);
  const startupCities =
    startup.cities && startup.cities.length > 0
      ? startup.cities
      : extractCityList(startup.city);

  if (userCities.length === 0 || startupCities.length === 0) return 0;

  for (const uc of userCities) {
    const ucNorm = normalizeCity(uc);
    for (const sc of startupCities) {
      if (ucNorm === normalizeCity(sc)) {
        overlapFacts.push({
          type: "city",
          userValue: uc,
          founderValue: sc,
          sourceUrl: startup.sourceUrls[0],
        });
        reasons.push(`Same city: ${sc}`);
        return MATCH_WEIGHTS.city;
      }
    }
  }
  return 0;
}

function scoreStage(
  user: UserProfile,
  startup: Startup,
  overlapFacts: OverlapFact[]
): number {
  if (startup.stage === "unknown") return 0;
  if (user.stagePreference.length === 0) return 0;
  if (user.stagePreference.includes("any")) {
    return Math.round(MATCH_WEIGHTS.stage * 0.5);
  }
  const matched = user.stagePreference.find((p) => p === startup.stage);
  if (matched) {
    overlapFacts.push({
      type: "stage",
      userValue: matched,
      founderValue: startup.stage,
      sourceUrl: startup.sourceUrls[0],
    });
    return MATCH_WEIGHTS.stage;
  }
  return 0;
}

export function scoreFounderMatch(
  user: UserProfile,
  founder: Founder,
  startup: Startup
): Match {
  const overlapFacts: OverlapFact[] = [];
  const reasons: string[] = [];

  const college = scoreCollege(user, founder, overlapFacts, reasons);
  const pastCompany = scorePastCompany(user, founder, overlapFacts, reasons);
  const skills = scoreSkills(user, startup, overlapFacts, reasons);
  const sectorAndInterest = scoreSectorAndInterest(
    user,
    startup,
    overlapFacts,
    reasons
  );
  const city = scoreCity(user, startup, overlapFacts, reasons);
  const stage = scoreStage(user, startup, overlapFacts);

  const scoreBreakdown: Record<string, number> = {
    college,
    pastCompany,
    skills,
    sectorAndInterest,
    city,
    stage,
  };

  const total = Math.min(
    100,
    college + pastCompany + skills + sectorAndInterest + city + stage
  );

  if (reasons.length === 0) {
    const cityDisplay =
      startup.cities && startup.cities.length > 0
        ? startup.cities.join(", ")
        : startup.city;
    reasons.push(`${startup.sector} startup in ${cityDisplay}`);
  }

  return {
    userId: user.id,
    founderId: founder.id,
    score: total,
    scoreBreakdown,
    reasons: reasons.slice(0, 3),
    overlapFacts,
  };
}

export interface RankedFounderMatch {
  match: Match;
  founder: Founder;
  startup: Startup;
}

export function rankFoundersForUser(
  user: UserProfile,
  founders: Founder[],
  startups: Startup[]
): RankedFounderMatch[] {
  const startupMap = new Map(startups.map((s) => [s.id, s]));
  const results: RankedFounderMatch[] = [];

  for (const founder of founders) {
    const startup = startupMap.get(founder.startupId);
    if (!startup) continue;
    const match = scoreFounderMatch(user, founder, startup);
    results.push({ match, founder, startup });
  }

  return results.sort((a, b) => b.match.score - a.match.score);
}
