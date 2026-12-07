import {
  KNOWN_CITIES,
  KNOWN_COLLEGES,
  KNOWN_COMPANIES,
  KNOWN_SKILLS,
} from "@/config/skills-dictionary";
import { scoreFounderMatch } from "@/lib/matching";
import type {
  ClaimEntry,
  Founder,
  OverlapFact,
  ProfileFieldClaim,
  Startup,
  UserProfile,
} from "@/lib/schemas";

const FABRICATION_OR_UNVERIFIED_PATTERNS = [
  /\bmutual\s+(friend|contact|connection)\b/i,
  /\breferred\s+by\b/i,
  /\bintroduced\s+by\b/i,
  /\bwe\s+met\b/i,
  /\bhuge\s+fan\b/i,
  /\blove\s+what\s+you('re|\s+are)\s+(building|doing)\b/i,
  /\bimpressed\s+by\b/i,
  /\bworld[- ]class\b/i,
  /\bgroundbreaking\b/i,
  /\b(arr|mrr|revenue|valuation|gmv|users|customers|clients|downloads)\b/i,
  /\braised\s+[\$₹€£]?\d/i,
  /\b(10x|100x|exponential\s+growth)\b/i,
  /\bwe\s+both\b/i,
];

const ROLE_TITLE_KEYWORDS = [
  "cto",
  "ceo",
  "vp",
  "director",
  "staff engineer",
  "principal engineer",
  "lead engineer",
  "founding engineer",
  "software engineer",
  "backend engineer",
  "frontend engineer",
  "product manager",
  "intern",
];

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWholePhrase(sentenceLower: string, phrase: string): boolean {
  const val = normalize(phrase);
  if (val.length < 2) return false;
  const re = new RegExp(`(^|[^a-z0-9+])${escapeRegExp(val)}([^a-z0-9+]|$)`, "i");
  return re.test(sentenceLower);
}

export function splitIntoSentences(body: string): string[] {
  return body
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function getAllowedCorpus(
  user: UserProfile,
  founder: Founder,
  startup: Startup,
  overlaps: OverlapFact[]
): Set<string> {
  const items = new Set<string>();
  const add = (v: string | null | undefined) => {
    if (v && v.trim()) items.add(normalize(v));
  };

  add(user.name);
  add(user.city);
  user.city.split(/[;,]/).forEach(add);
  user.skills.forEach(add);
  user.interests.forEach(add);
  user.targetSectors.forEach(add);
  user.education.forEach((e) => {
    add(e.college);
    add(e.degree);
    if (e.gradYear !== null) add(String(e.gradYear));
  });
  user.roles.forEach((r) => {
    add(r.company);
    add(r.title);
    add(r.sector);
    if (r.years !== null) add(String(r.years));
  });

  add(founder.name);
  add(founder.name.replace(/^\[SAMPLE\]\s*/i, ""));
  if (!founder.titleIsFallback) {
    add(founder.title);
  }
  add(founder.college);
  founder.pastCompanies.forEach(add);

  add(startup.name);
  add(startup.name.replace(/^\[SAMPLE\]\s*/i, ""));
  add(startup.sector);
  add(startup.city);
  add(startup.primaryCity);
  startup.cities?.forEach(add);
  if (startup.stage !== "unknown") add(startup.stage);
  add(startup.hiringSignal);
  startup.techStack.forEach(add);

  overlaps.forEach((o) => {
    add(o.userValue);
    add(o.founderValue);
  });

  return items;
}

/**
 * Ensures every recognized entity, duration/metric number, or role title
 * asserted in the sentence actually exists in stored data.
 */
function hasUnverifiedEntityOrMetric(
  sentence: string,
  user: UserProfile,
  founder: Founder,
  startup: Startup,
  overlaps: OverlapFact[]
): boolean {
  const lower = normalize(sentence);
  const allowed = getAllowedCorpus(user, founder, startup, overlaps);

  // 1. Verify any numeric durations/metrics (excluding standard "15-minute" CTA).
  const cleanedForCta = lower.replace(/\b15[- ]minute\b/g, "");
  const numericClaims = cleanedForCta.match(/\b\d+(?:\.\d+)?\s*(?:\+?\s*)?(?:years?|yrs?|months?|%|x|crores?|lakhs?|million|billion|k)\b/gi);
  if (numericClaims) {
    for (const claim of numericClaims) {
      const numMatch = claim.match(/\d+(?:\.\d+)?/);
      const numStr = numMatch?.[0] ?? "";
      const allowedYears = user.roles
        .map((r) => (r.years !== null ? String(r.years) : ""))
        .filter(Boolean);
      const hiringSignalLower = normalize(startup.hiringSignal ?? "");
      const inHiringSignal =
        hiringSignalLower && hiringSignalLower.includes(claim.toLowerCase());
      if (!allowedYears.includes(numStr) && !inHiringSignal) {
        return true;
      }
    }
  }

  // 2. Any known company mentioned must belong to user roles, founder pastCompanies, or startup name.
  for (const company of KNOWN_COMPANIES) {
    if (containsWholePhrase(lower, company) && !allowed.has(normalize(company))) {
      return true;
    }
  }

  // 3. Any known college mentioned must belong to user education or founder college.
  for (const college of KNOWN_COLLEGES) {
    if (containsWholePhrase(lower, college) && !allowed.has(normalize(college))) {
      return true;
    }
  }

  // 4. Any known skill mentioned must belong to user skills or startup techStack.
  for (const skill of KNOWN_SKILLS) {
    if (containsWholePhrase(lower, skill) && !allowed.has(normalize(skill))) {
      return true;
    }
  }

  // 5. Any known city mentioned must belong to user city or startup city.
  for (const city of KNOWN_CITIES) {
    if (containsWholePhrase(lower, city) && !allowed.has(normalize(city))) {
      return true;
    }
  }

  // 6. Any explicit role title keyword asserted for the candidate must match user roles or founder title / hiringSignal.
  for (const titleKw of ROLE_TITLE_KEYWORDS) {
    if (containsWholePhrase(lower, titleKw)) {
      const matchesUserRole = user.roles.some((r) =>
        normalize(r.title).includes(titleKw)
      );
      const matchesStartupSignal = normalize(startup.hiringSignal ?? "").includes(titleKw);
      const matchesFounderTitle =
        !founder.titleIsFallback &&
        normalize(founder.title ?? "").includes(titleKw);
      if (!matchesUserRole && !matchesStartupSignal && !matchesFounderTitle) {
        return true;
      }
    }
  }

  // 7. If sentence claims shared founder background ("similar to your background at X" / "your time at X"),
  // an actual OverlapFact of type pastCompany or college must exist for X.
  if (/\b(your\s+background|your\s+time|similar\s+to\s+your|shared\s+background|alumni\s+connection)\b/i.test(lower)) {
    const matchesActualOverlap = overlaps.some(
      (o) =>
        (o.type === "pastCompany" || o.type === "college") &&
        (containsWholePhrase(lower, o.userValue) ||
          containsWholePhrase(lower, o.founderValue))
    );
    if (!matchesActualOverlap) {
      return true;
    }
  }

  // 8. Do not allow quoting a fallback founder title directly unless phrased as "co-founder of <startup>"
  if (founder.titleIsFallback && founder.title) {
    const titleLower = normalize(founder.title);
    if (containsWholePhrase(lower, titleLower)) {
      const allowedPhrase = `co-founder of ${normalize(startup.name)}`;
      if (!lower.includes(allowedPhrase)) {
        return true;
      }
    }
  }

  return false;
}

function isPureGreetingOrSignoff(
  sentence: string,
  user: UserProfile,
  founder: Founder
): ProfileFieldClaim | null {
  const clean = sentence.trim();
  if (/^(best|regards|thanks|cheers|sincerely)[,!.]?$/i.test(clean)) {
    return { kind: "profileField", field: "signoff", value: clean };
  }
  if (/^looking forward to (hearing from you|connecting)[.!]*$/i.test(clean)) {
    return { kind: "profileField", field: "signoff", value: clean };
  }
  const userName = user.name.trim();
  if (userName && normalize(clean) === normalize(userName)) {
    return { kind: "profileField", field: "user.name", value: userName };
  }
  const founderFirst = founder.name.replace(/^\[SAMPLE\]\s*/i, "").split(" ")[0];
  const politeGreetingTail =
    "(?:[,!.]\\s*(?:i\\s+)?hope\\s+(?:you(?:'re|’re|\\s+are)\\s+doing\\s+well|your\\s+week\\s+is\\s+(?:going\\s+)?well|all\\s+is\\s+well|this\\s+finds\\s+you\\s+well))?";
  if (
    founderFirst &&
    new RegExp(
      `^(hi|hello|hey|dear)\\s+${escapeRegExp(founderFirst)}${politeGreetingTail}[,!.]?$`,
      "i"
    ).test(clean)
  ) {
    return { kind: "profileField", field: "founder.name", value: founder.name };
  }
  if (
    /^(?:i\s+)?hope\s+(?:you(?:'re|’re|\s+are)\s+doing\s+well|your\s+week\s+is\s+(?:going\s+)?well|all\s+is\s+well)[.!]*$/i.test(
      clean
    )
  ) {
    return { kind: "profileField", field: "greeting", value: clean };
  }
  return null;
}

function isStandardCta(sentence: string, startup: Startup): ProfileFieldClaim | null {
  const lower = normalize(sentence);
  const asksForChat =
    /\b(15-minute|brief|quick)\s+(chat|call)\b/i.test(lower) ||
    /\bopen\s+to\s+a\b/i.test(lower) ||
    /\bwelcome\s+a\b/i.test(lower);

  if (!asksForChat) return null;

  if (
    containsWholePhrase(lower, startup.name) ||
    containsWholePhrase(lower, startup.name.replace(/^\[SAMPLE\]\s*/i, "")) ||
    /\byour\s+team\b/i.test(lower)
  ) {
    return {
      kind: "profileField",
      field: "cta.meetingRequest",
      value: startup.name,
    };
  }
  return null;
}

function findSupportingProfileField(
  sentenceLower: string,
  user: UserProfile,
  startup: Startup
): ProfileFieldClaim | null {
  if (startup.hiringSignal && containsWholePhrase(sentenceLower, startup.hiringSignal)) {
    return {
      kind: "profileField",
      field: "startup.hiringSignal",
      value: startup.hiringSignal,
    };
  }

  for (const role of user.roles) {
    if (role.company && containsWholePhrase(sentenceLower, role.company)) {
      return {
        kind: "profileField",
        field: "user.roles.company",
        value: role.company,
      };
    }
    if (role.title && containsWholePhrase(sentenceLower, role.title)) {
      return {
        kind: "profileField",
        field: "user.roles.title",
        value: role.title,
      };
    }
  }

  for (const ed of user.education) {
    if (ed.college && containsWholePhrase(sentenceLower, ed.college)) {
      return {
        kind: "profileField",
        field: "user.education.college",
        value: ed.college,
      };
    }
  }

  for (const skill of user.skills) {
    if (containsWholePhrase(sentenceLower, skill)) {
      return {
        kind: "profileField",
        field: "user.skills",
        value: skill,
      };
    }
  }

  for (const userCity of user.city.split(/[;,]/).map((c) => c.trim()).filter(Boolean)) {
    if (containsWholePhrase(sentenceLower, userCity)) {
      return {
        kind: "profileField",
        field: "user.city",
        value: userCity,
      };
    }
  }

  if (user.name && containsWholePhrase(sentenceLower, user.name)) {
    return {
      kind: "profileField",
      field: "user.name",
      value: user.name,
    };
  }

  if (startup.sector && containsWholePhrase(sentenceLower, startup.sector)) {
    return {
      kind: "profileField",
      field: "startup.sector",
      value: startup.sector,
    };
  }

  return null;
}

/**
 * Strictly maps every sentence in the outreach email to a stored OverlapFact,
 * a stored UserProfile/Startup field, or null (unsupported / inaccurate claim).
 */
export function runClaimsCheck(
  body: string,
  user: UserProfile,
  founder: Founder,
  startup: Startup,
  overlaps: OverlapFact[]
): ClaimEntry[] {
  const sentences = splitIntoSentences(body);

  return sentences.map((sentence) => {
    if (FABRICATION_OR_UNVERIFIED_PATTERNS.some((re) => re.test(sentence))) {
      return { sentence, supportedBy: null };
    }

    if (hasUnverifiedEntityOrMetric(sentence, user, founder, startup, overlaps)) {
      return { sentence, supportedBy: null };
    }

    const lower = normalize(sentence);

    for (const overlap of overlaps) {
      if (
        containsWholePhrase(lower, overlap.userValue) ||
        containsWholePhrase(lower, overlap.founderValue)
      ) {
        return { sentence, supportedBy: overlap };
      }
    }

    const greetingOrSignoff = isPureGreetingOrSignoff(sentence, user, founder);
    if (greetingOrSignoff) {
      return { sentence, supportedBy: greetingOrSignoff };
    }

    const cta = isStandardCta(sentence, startup);
    if (cta) {
      return { sentence, supportedBy: cta };
    }

    const fieldSupport = findSupportingProfileField(lower, user, startup);
    if (fieldSupport) {
      return { sentence, supportedBy: fieldSupport };
    }

    return { sentence, supportedBy: null };
  });
}

/**
 * Pure browser-safe claims check entrypoint that computes overlaps if not provided.
 */
export function checkClaims(
  body: string,
  user: UserProfile,
  founder: Founder,
  startup: Startup,
  overlaps?: OverlapFact[]
): ClaimEntry[] {
  const resolvedOverlaps =
    overlaps ?? scoreFounderMatch(user, founder, startup).overlapFacts;
  return runClaimsCheck(body, user, founder, startup, resolvedOverlaps);
}

export function stripUnsupportedSentences(claimsMap: ClaimEntry[]): string {
  return claimsMap
    .filter((entry) => entry.supportedBy !== null)
    .map((entry) => entry.sentence)
    .join("\n\n");
}
