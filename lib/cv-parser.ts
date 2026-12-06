import Fuse from "fuse.js";
import {
  KNOWN_CITIES,
  KNOWN_SECTORS,
  KNOWN_SKILLS,
} from "@/config/skills-dictionary";
import { CITY_ALIASES } from "@/config/weights";
import companiesData from "@/data/companies.json";
import institutionsData from "@/data/institutions.json";
import type {
  ActivityItem,
  Education,
  FieldConfidence,
  ProjectItem,
  Role,
  UserProfile,
} from "@/lib/schemas";

export type SectionName =
  | "header"
  | "summary"
  | "education"
  | "experience"
  | "projects"
  | "skills"
  | "activities"
  | "achievements"
  | "certifications"
  | "interests"
  | "other";

export interface SectionSpan {
  section: SectionName;
  startLine: number;
  endLine: number;
  headingLine?: string;
}

export interface ParsedCvDiagnostics {
  profile: Partial<UserProfile>;
  sections: SectionSpan[];
  lines: string[];
}

const HEADING_ALIASES: { section: SectionName; label: string }[] = [
  { section: "summary", label: "Summary" },
  { section: "summary", label: "Professional Summary" },
  { section: "summary", label: "Career Summary" },
  { section: "summary", label: "Profile" },
  { section: "summary", label: "About Me" },
  { section: "summary", label: "Objective" },
  { section: "education", label: "Education" },
  { section: "education", label: "Academic Background" },
  { section: "education", label: "Academics" },
  { section: "education", label: "Qualifications" },
  { section: "experience", label: "Experience" },
  { section: "experience", label: "Work Experience" },
  { section: "experience", label: "Professional Experience" },
  { section: "experience", label: "Internships" },
  { section: "experience", label: "Internship" },
  { section: "experience", label: "Employment" },
  { section: "experience", label: "Employment History" },
  { section: "experience", label: "Work History" },
  { section: "experience", label: "Career History" },
  { section: "projects", label: "Projects" },
  { section: "projects", label: "Featured Project" },
  { section: "projects", label: "Featured Projects" },
  { section: "projects", label: "Other Projects" },
  { section: "projects", label: "Personal Projects" },
  { section: "projects", label: "Academic Projects" },
  { section: "projects", label: "Key Projects" },
  { section: "projects", label: "Selected Projects" },
  { section: "projects", label: "Open Source" },
  { section: "skills", label: "Skills" },
  { section: "skills", label: "Technical Skills" },
  { section: "skills", label: "Skills & Tools" },
  { section: "skills", label: "Core Competencies" },
  { section: "skills", label: "Tech Stack" },
  { section: "skills", label: "Technologies" },
  { section: "skills", label: "Tools & Technologies" },
  { section: "activities", label: "Positions of Responsibility" },
  { section: "activities", label: "Leadership" },
  { section: "activities", label: "Leadership & Activities" },
  { section: "activities", label: "Leadership and Activities" },
  { section: "activities", label: "Extracurricular" },
  { section: "activities", label: "Extracurricular Activities" },
  { section: "activities", label: "Activities" },
  { section: "activities", label: "Clubs & Leadership" },
  { section: "activities", label: "Clubs & Activities" },
  { section: "achievements", label: "Achievements" },
  { section: "achievements", label: "Awards" },
  { section: "achievements", label: "Honors & Awards" },
  { section: "certifications", label: "Certifications" },
  { section: "certifications", label: "Licenses & Certifications" },
  { section: "interests", label: "Interests" },
  { section: "interests", label: "Areas of Interest" },
  { section: "interests", label: "Research Interests" },
];

const headingFuse = new Fuse(HEADING_ALIASES, {
  keys: ["label"],
  threshold: 0.25,
  includeScore: true,
});

interface InstitutionTerm {
  canonical: string;
  term: string;
}

const INSTITUTION_TERMS: InstitutionTerm[] = (
  institutionsData as { canonical: string; aliases: string[] }[]
).flatMap((entry) => [
  { canonical: entry.canonical, term: entry.canonical },
  ...entry.aliases.map((alias) => ({ canonical: entry.canonical, term: alias })),
]);

const institutionFuse = new Fuse(INSTITUTION_TERMS, {
  keys: ["term"],
  threshold: 0.28,
  includeScore: true,
  ignoreLocation: true,
  minMatchCharLength: 3,
});

interface CompanyEntry {
  company: string;
  aliases: string[];
  sector: string;
}

const COMPANIES_LIST = companiesData as CompanyEntry[];

const TITLE_REGEX =
  /\b(founding\s+engineer|software\s+development\s+engineer|software\s+engineering\s+intern|full[- ]?stack\s+(?:software\s+)?(?:developer|engineer)(?:\s+intern)?|software\s+engineer(?:\s+intern)?|senior\s+software\s+engineer|staff\s+engineer|backend\s+(?:engineer|developer|intern)|frontend\s+(?:engineer|developer|intern)|ml\s+engineer|ai\s+engineer|data\s+scientist|data\s+engineer|devops\s+engineer|product\s+manager|sde[- ]?[123]?|swe|engineer|developer|intern|analyst|associate|architect|research\s+assistant)\b/i;

const DEGREE_REGEX =
  /\b(B\.?\s?Tech|M\.?\s?Tech|B\.?\s?E\.?|M\.?\s?E\.?|M\.?\s?S\.?|B\.?\s?Sc|M\.?\s?Sc|BCA|MCA|MBA|BBA|Ph\.?\s?D|Bachelor(?:'s)?|Master(?:'s)?)\b(?:\s*(?:,|in|of)\s+(?![—–|])[A-Za-z&/\s]{2,40}?(?=\s*(?:—|–|\||$|,\s*(?:19|20)\d{2}|\b(?:19|20)\d{2}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b)))?/i;

const DEGREE_ONLY_REGEX =
  /^\s*(B\.?\s?Tech|M\.?\s?Tech|B\.?\s?E\.?|M\.?\s?S\.?|B\.?\s?Sc|M\.?\s?Sc|BCA|MCA|MBA|BBA|Ph\.?\s?D|Bachelor(?:'s)?|Master(?:'s)?)\b/i;

const BULLET_LINE_REGEX = /^[-•*▪▫◦‣●]\s*/;

const ADDITIONAL_INDIAN_CITIES = [
  "Guwahati",
  "Jaipur",
  "Chandigarh",
  "Kochi",
  "Indore",
  "Bhubaneswar",
  "Lucknow",
  "Patna",
  "Thiruvananthapuram",
  "Surat",
  "Nagpur",
  "Vadodara",
  "Coimbatore",
  "Visakhapatnam",
  "Shillong",
  "Silchar",
  "Ranchi",
  "Dehradun",
];

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchKeyword(text: string, keyword: string): boolean {
  const escaped = escapeRegExp(keyword);
  const pattern = new RegExp(`(^|[^a-z0-9+])${escaped}([^a-z0-9+]|$)`, "i");
  return pattern.test(text);
}

function isHeadingCase(candidate: string): boolean {
  const alphaChars = candidate.replace(/[^a-zA-Z]/g, "");
  if (alphaChars.length < 3) return false;
  const upperCount = alphaChars.replace(/[^A-Z]/g, "").length;
  if (upperCount / alphaChars.length >= 0.7) return true;

  // Title Case check: words >= 3 chars (except connectors) begin with capital letter
  const words = candidate.split(/\s+/).filter(Boolean);
  const connectors = new Set(["of", "and", "&", "in", "for", "the", "to"]);
  return words.every((w) => {
    const clean = w.replace(/[^a-zA-Z&]/g, "");
    if (!clean) return true;
    if (connectors.has(clean.toLowerCase())) return true;
    return /^[A-Z]/.test(clean);
  });
}

function matchSectionHeading(
  headingCandidate: string,
  hasColon: boolean,
  currentSection: SectionName
): SectionName | null {
  const clean = headingCandidate.trim();
  if (!clean || clean.length > 48) return null;
  if (/[.;!?]$/.test(clean)) return null;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length >= 5) return null;
  if (!isHeadingCase(clean)) return null;

  const lower = clean.toLowerCase();
  if (
    hasColon &&
    (currentSection === "projects" || currentSection === "experience") &&
    /^(stack|tech|tools|program|environment|role|duration|location)$/i.test(lower)
  ) {
    return null;
  }

  const exact = HEADING_ALIASES.find((a) => a.label.toLowerCase() === lower);
  if (exact) return exact.section;

  if (clean.length < 6) return null;
  const hits = headingFuse.search(clean);
  if (hits.length > 0 && (hits[0].score ?? 1) <= 0.25) {
    return hits[0].item.section;
  }
  return null;
}

export function splitIntoSections(lines: string[]): {
  buckets: Record<SectionName, { lineNum: number; text: string }[]>;
  spans: SectionSpan[];
} {
  const buckets: Record<SectionName, { lineNum: number; text: string }[]> = {
    header: [],
    summary: [],
    education: [],
    experience: [],
    projects: [],
    skills: [],
    activities: [],
    achievements: [],
    certifications: [],
    interests: [],
    other: [],
  };

  const spans: SectionSpan[] = [];
  let current: SectionName = "header";
  let spanStart = 1;
  let spanHeading: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const raw = lines[i].trim();
    if (!raw) continue;

    if (!BULLET_LINE_REGEX.test(raw)) {
      const cleaned = raw.replace(/^[|\s]+/, "").trim();
      const colonIdx = cleaned.indexOf(":");
      const headingCandidate =
        colonIdx > 0 && colonIdx <= 30
          ? cleaned.slice(0, colonIdx).trim()
          : cleaned;

      const matchedSection = matchSectionHeading(
        headingCandidate,
        colonIdx > 0,
        current
      );
      if (matchedSection) {
        if (i > 0) {
          spans.push({
            section: current,
            startLine: spanStart,
            endLine: lineNum - 1,
            headingLine: spanHeading,
          });
        }
        current = matchedSection;
        spanStart = lineNum;
        spanHeading = raw;

        if (colonIdx > 0) {
          const remainder = cleaned.slice(colonIdx + 1).trim();
          if (remainder) {
            buckets[current].push({ lineNum, text: remainder });
          }
        }
        continue;
      }
    }

    buckets[current].push({ lineNum, text: raw });
  }

  if (lines.length > 0) {
    spans.push({
      section: current,
      startLine: spanStart,
      endLine: lines.length,
      headingLine: spanHeading,
    });
  }

  return { buckets, spans };
}

function extractName(headerLines: string[]): string {
  for (const rawLine of headerLines.slice(0, 5)) {
    const firstSegment = rawLine.split(/[|•·]/)[0]?.trim() ?? "";
    if (!firstSegment) continue;
    if (
      firstSegment.includes("@") ||
      /https?:\/\//i.test(firstSegment) ||
      /\d{4,}/.test(firstSegment) ||
      /^(resume|curriculum\s+vitae|cv)$/i.test(firstSegment) ||
      TITLE_REGEX.test(firstSegment)
    ) {
      continue;
    }
    if (
      firstSegment.length >= 2 &&
      firstSegment.length <= 48 &&
      /^[a-zA-Z.\s'-]+$/.test(firstSegment)
    ) {
      return firstSegment;
    }
  }
  return "";
}

function extractEmail(text: string): string {
  const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : "";
}

function normalizeCityName(raw: string): string {
  const normalized = CITY_ALIASES[raw.toLowerCase()];
  if (normalized === "bengaluru") return "Bengaluru";
  if (normalized === "delhi ncr") return "Delhi NCR";
  if (normalized === "mumbai") return "Mumbai";
  return raw.replace(/\b\w/g, (c) => c.toUpperCase());
}

function extractCity(
  headerLines: { lineNum: number; text: string }[]
): { city: string; confidence: FieldConfidence; sourceSnippet?: string } {
  const allCities = [...KNOWN_CITIES, ...ADDITIONAL_INDIAN_CITIES];

  for (const item of headerLines.slice(0, 8)) {
    const line = item.text;
    const lower = line.toLowerCase();

    for (const city of allCities) {
      if (matchKeyword(lower, city)) {
        return {
          city: normalizeCityName(city),
          confidence: "high",
          sourceSnippet: line,
        };
      }
    }
    for (const alias of Object.keys(CITY_ALIASES)) {
      if (matchKeyword(lower, alias)) {
        return {
          city: normalizeCityName(alias),
          confidence: "high",
          sourceSnippet: line,
        };
      }
    }

    const indiaMatch = line.match(
      /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*[A-Za-z\s]+,\s*India\b/
    );
    if (indiaMatch?.[1]) {
      return {
        city: indiaMatch[1].trim(),
        confidence: "high",
        sourceSnippet: line,
      };
    }
  }

  return { city: "", confidence: "low" };
}

function matchInstitution(rawCandidate: string): string | null {
  const clean = rawCandidate
    .replace(/\b(20\d{2}|19\d{2})\b/g, " ")
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\b/gi, " ")
    .replace(/CGPA.*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (clean.length < 3) return null;
  if (DEGREE_ONLY_REGEX.test(clean) && clean.split(/\s+/).length <= 3) return null;

  // Try whole string and sub-segments split on dash/pipe/comma
  const segments = [
    clean,
    ...clean
      .split(/[—–|,]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3 && !DEGREE_ONLY_REGEX.test(s)),
  ];

  // 1. Exact case-insensitive canonical or alias match
  for (const seg of segments) {
    const segLower = seg.toLowerCase();
    for (const item of INSTITUTION_TERMS) {
      if (item.term.toLowerCase() === segLower) {
        return item.canonical;
      }
    }
  }

  // 2. Fuse.js fuzzy match with tuned threshold
  let bestCanonical: string | null = null;
  let bestScore = 1;

  for (const seg of segments) {
    const hits = institutionFuse.search(seg);
    if (hits.length > 0 && hits[0].score !== undefined) {
      if (hits[0].score <= 0.28 && hits[0].score < bestScore) {
        bestScore = hits[0].score;
        bestCanonical = hits[0].item.canonical;
      }
    }
  }

  return bestCanonical;
}

function parseEduYears(text: string): {
  startYear: number | null;
  endYear: number | null;
  gradYear: number | null;
} {
  const rangeMatch = text.match(
    /\b(19\d{2}|20\d{2})\s*[-–—to]+\s*(19\d{2}|20\d{2}|present|current)\b/i
  );
  if (rangeMatch) {
    const startYear = Number(rangeMatch[1]);
    const endYear = /present|current/i.test(rangeMatch[2])
      ? new Date().getFullYear()
      : Number(rangeMatch[2]);
    return { startYear, endYear, gradYear: endYear };
  }

  const singleYearMatch = text.match(/\b(19\d{2}|20\d{2})\b/);
  if (singleYearMatch) {
    const yr = Number(singleYearMatch[1]);
    return { startYear: null, endYear: yr, gradYear: yr };
  }

  return { startYear: null, endYear: null, gradYear: null };
}

function extractEducation(
  educationItems: { lineNum: number; text: string }[]
): Education[] {
  const results: Education[] = [];
  const seenKeys = new Set<string>();

  const candidateLines = educationItems.filter(
    (item) =>
      !BULLET_LINE_REGEX.test(item.text) &&
      !/^(CGPA|GPA|Percentage|Coursework|Relevant\s+Coursework)\s*[:\-]/i.test(
        item.text
      )
  );

  for (let i = 0; i < candidateLines.length; i++) {
    const line = candidateLines[i].text;
    const nextLine = candidateLines[i + 1]?.text ?? "";

    const lineHasDegree = DEGREE_REGEX.test(line);
    const lineMatch = matchInstitution(line);
    const nextHasDegree = DEGREE_REGEX.test(nextLine);
    const nextMatch = nextLine ? matchInstitution(nextLine) : null;

    // Combine two-line block if institution is on line i and degree/year is on line i+1 (or vice versa)
    const shouldCombine =
      Boolean(nextLine) &&
      ((lineMatch && !lineHasDegree && nextHasDegree) ||
        (lineHasDegree && !lineMatch && nextMatch));

    const blockText = shouldCombine ? `${line} ${nextLine}` : line;
    const degreeMatch = blockText.match(DEGREE_REGEX);
    const degree = degreeMatch ? degreeMatch[0].replace(/,\s*$/, "").trim() : "";
    const years = parseEduYears(blockText);

    // Strip degree phrase before matching institution so degree never bleeds into college
    const strippedForCollege = degree
      ? blockText.replace(degree, " ").trim()
      : blockText;
    const matchedCollege =
      matchInstitution(strippedForCollege) ??
      (shouldCombine ? lineMatch ?? nextMatch : null);

    if (!matchedCollege && !degree) continue;

    const college = matchedCollege ?? "";
    const confidence: FieldConfidence =
      matchedCollege && (years.endYear !== null || years.gradYear !== null)
        ? "high"
        : "low";

    const dedupeKey = `${college.toLowerCase()}|${degree.toLowerCase()}`;
    if (!seenKeys.has(dedupeKey)) {
      seenKeys.add(dedupeKey);
      results.push({
        college,
        degree,
        gradYear: years.gradYear,
        startYear: years.startYear,
        endYear: years.endYear,
        confidence,
        sourceSnippet: blockText,
      });
    }

    if (shouldCombine) {
      i++;
    }
  }

  return results;
}

export interface ParsedDateRange {
  raw: string;
  start: string;
  end: string;
  years: number;
}

export function parseDateRange(text: string): ParsedDateRange | null {
  // 1. Same-year month range: "Feb – Mar 2026"
  const sameYearMonthMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s*[-–—to]+\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?,?\s*(19\d{2}|20\d{2})\b/i
  );
  if (sameYearMonthMatch) {
    const m1 = MONTH_INDEX[sameYearMonthMatch[1].toLowerCase()];
    const m2 = MONTH_INDEX[sameYearMonthMatch[2].toLowerCase()];
    const yr = Number(sameYearMonthMatch[3]);
    if (m1 !== undefined && m2 !== undefined) {
      const months = Math.max(1, m2 - m1 + 1);
      const years = Math.round((months / 12) * 10) / 10;
      return {
        raw: sameYearMonthMatch[0],
        start: `${sameYearMonthMatch[1]} ${yr}`,
        end: `${sameYearMonthMatch[2]} ${yr}`,
        years: Math.max(0.1, years),
      };
    }
  }

  // 2. Month Year - Month Year / Present: "Jan 2024 - Present" or "May 2024 - May 2025"
  const fullMonthRangeMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(19\d{2}|20\d{2})\s*[-–—to]+\s*(?:(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(19\d{2}|20\d{2})|(Present|Current|Now))\b/i
  );
  if (fullMonthRangeMatch) {
    const m1 = MONTH_INDEX[fullMonthRangeMatch[1].toLowerCase()] ?? 0;
    const y1 = Number(fullMonthRangeMatch[2]);
    const now = new Date();
    const isPresent = Boolean(fullMonthRangeMatch[5]);
    const m2 = isPresent
      ? now.getMonth()
      : MONTH_INDEX[(fullMonthRangeMatch[3] ?? "").toLowerCase()] ?? 0;
    const y2 = isPresent ? now.getFullYear() : Number(fullMonthRangeMatch[4]);

    const diffMonths = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
    const years =
      diffMonths === 12 ? 1 : Math.round((diffMonths / 12) * 10) / 10;
    return {
      raw: fullMonthRangeMatch[0],
      start: `${fullMonthRangeMatch[1]} ${y1}`,
      end: isPresent
        ? "Present"
        : `${fullMonthRangeMatch[3]} ${fullMonthRangeMatch[4]}`,
      years: Math.max(0.1, years),
    };
  }

  // 3. Numeric MM/YYYY - MM/YYYY or Present: "06/2024 - 08/2024"
  const numericMonthMatch = text.match(
    /\b(0?[1-9]|1[0-2])\/(19\d{2}|20\d{2})\s*[-–—to]+\s*(?:(0?[1-9]|1[0-2])\/(19\d{2}|20\d{2})|(Present|Current|Now))\b/i
  );
  if (numericMonthMatch) {
    const m1 = Number(numericMonthMatch[1]) - 1;
    const y1 = Number(numericMonthMatch[2]);
    const now = new Date();
    const isPresent = Boolean(numericMonthMatch[5]);
    const m2 = isPresent ? now.getMonth() : Number(numericMonthMatch[3]) - 1;
    const y2 = isPresent ? now.getFullYear() : Number(numericMonthMatch[4]);
    const totalMonths =
      y1 === y2 ? Math.max(1, m2 - m1 + 1) : Math.max(1, (y2 - y1) * 12 + (m2 - m1));
    const years =
      totalMonths === 12 ? 1 : Math.round((totalMonths / 12) * 10) / 10;
    return {
      raw: numericMonthMatch[0],
      start: `${numericMonthMatch[1]}/${y1}`,
      end: isPresent
        ? "Present"
        : `${numericMonthMatch[3]}/${numericMonthMatch[4]}`,
      years: Math.max(0.1, years),
    };
  }

  // 4. Year - Year / Present: "2023 - 2024"
  const yearRangeMatch = text.match(
    /\b(19\d{2}|20\d{2})\s*[-–—to]+\s*(19\d{2}|20\d{2}|Present|Current|Now)\b/i
  );
  if (yearRangeMatch) {
    const y1 = Number(yearRangeMatch[1]);
    const isPresent = /present|current|now/i.test(yearRangeMatch[2]);
    const y2 = isPresent ? new Date().getFullYear() : Number(yearRangeMatch[2]);
    const diff = Math.max(0, y2 - y1);
    return {
      raw: yearRangeMatch[0],
      start: String(y1),
      end: isPresent ? "Present" : String(y2),
      years: diff === 0 ? 0.5 : diff,
    };
  }

  return null;
}

function lookupCompanyAndSector(rawCompany: string): {
  company: string;
  sector: string;
  matchedLookup: boolean;
} {
  const cleaned = rawCompany.trim();
  const baseSegment = cleaned.split(/[,(]/)[0]?.trim() ?? cleaned;

  for (const entry of COMPANIES_LIST) {
    const names = [entry.company, ...entry.aliases];
    if (
      names.some(
        (n) =>
          n.toLowerCase() === baseSegment.toLowerCase() ||
          n.toLowerCase() === cleaned.toLowerCase() ||
          matchKeyword(baseSegment, n)
      )
    ) {
      return {
        company: entry.company,
        sector: entry.sector,
        matchedLookup: true,
      };
    }
  }

  // Fallback: explicit sector keyword only; never guess
  let sector = "";
  const lower = cleaned.toLowerCase();
  for (const s of KNOWN_SECTORS) {
    if (matchKeyword(lower, s)) {
      sector = s;
      break;
    }
  }

  return {
    company: baseSegment.replace(/\s+/g, " ").trim(),
    sector,
    matchedLookup: false,
  };
}

function isValidCompanyField(company: string): boolean {
  const trimmed = company.trim();
  if (!trimmed || trimmed.length < 2) return false;
  if (/^[a-z]/.test(trimmed)) return false;
  if (trimmed.split(/\s+/).length > 6) return false;
  if (/\.(com|io|org|app|vercel)\b/i.test(trimmed)) return false;
  return true;
}

function splitRoleHeader(
  headerWithoutDate: string,
  nextLineWithoutDate: string
): { company: string; title: string } | null {
  const clean = headerWithoutDate.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();

  // 1. "<Title> at <Company>" or "<Title> @ <Company>"
  const atMatch = clean.match(/^(.{2,65}?)\s+(?:at|@)\s+(.{2,65})$/i);
  if (atMatch && TITLE_REGEX.test(atMatch[1])) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }

  // 2. Delimited single line ("Title — Company" or "Company | Title")
  const parts = clean
    .split(/\s*[|—–]\s*|\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const titlePart = parts.find((p) => TITLE_REGEX.test(p));
    const otherPart = parts.find((p) => p !== titlePart);
    if (
      titlePart &&
      otherPart &&
      titlePart.toLowerCase() !== otherPart.toLowerCase()
    ) {
      return { title: titlePart, company: otherPart };
    }
  }

  // 3. Two-line role header (distinct Company line + Title line)
  const nextClean = nextLineWithoutDate
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    nextClean &&
    !BULLET_LINE_REGEX.test(nextClean) &&
    !/^[a-z]/.test(nextClean) &&
    !/^(Program|Stack|Tech Stack|Location)\s*:/i.test(nextClean)
  ) {
    const cleanHasTitle = TITLE_REGEX.test(clean);
    const nextHasTitle = TITLE_REGEX.test(nextClean);
    if (cleanHasTitle && !nextHasTitle) {
      return { title: clean, company: nextClean };
    }
    if (!cleanHasTitle && nextHasTitle) {
      return { title: nextClean, company: clean };
    }
  }

  return null;
}

function extractRoles(
  experienceItems: { lineNum: number; text: string }[]
): Role[] {
  const roles: Role[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < experienceItems.length; i++) {
    const line = experienceItems[i].text.trim();
    if (
      !line ||
      BULLET_LINE_REGEX.test(line) ||
      /^[a-z]/.test(line) ||
      /^(Program|Stack|Tech Stack|Tools|Location)\s*:/i.test(line)
    ) {
      continue;
    }

    const nextLine = experienceItems[i + 1]?.text.trim() ?? "";
    const nextIsHeaderCandidate =
      Boolean(nextLine) &&
      !BULLET_LINE_REGEX.test(nextLine) &&
      !/^[a-z]/.test(nextLine) &&
      !/^(Program|Stack|Tech Stack|Tools|Location)\s*:/i.test(nextLine);

    const dateOnLine = parseDateRange(line);
    const dateOnNext = nextIsHeaderCandidate ? parseDateRange(nextLine) : null;
    const dateRange = dateOnLine ?? dateOnNext;

    // A valid role entry requires a date range on its header
    if (!dateRange) continue;

    const lineNoDate = dateOnLine ? line.replace(dateOnLine.raw, "").trim() : line;
    const nextNoDate = dateOnNext
      ? nextLine.replace(dateOnNext.raw, "").trim()
      : nextIsHeaderCandidate
        ? nextLine
        : "";

    const split = splitRoleHeader(lineNoDate, nextNoDate);
    if (!split) continue;

    const lookup = lookupCompanyAndSector(split.company);
    if (!isValidCompanyField(lookup.company)) continue;

    const key = `${lookup.company.toLowerCase()}|${split.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    roles.push({
      company: lookup.company,
      title: split.title,
      sector: lookup.sector,
      years: dateRange.years,
      start: dateRange.start,
      end: dateRange.end,
      confidence: lookup.matchedLookup ? "high" : "low",
      sourceSnippet: dateOnNext && !dateOnLine ? `${line} / ${nextLine}` : line,
    });

    if (!dateOnLine || (!split.title.includes("—") && nextNoDate && !lineNoDate.includes("—"))) {
      if (dateOnNext || split.company === nextNoDate || split.title === nextNoDate) {
        i++;
      }
    }
  }

  return roles;
}

function extractProjects(
  projectItems: { lineNum: number; text: string }[]
): ProjectItem[] {
  const projects: ProjectItem[] = [];
  let current: ProjectItem | null = null;
  let expectingWrappedContinuation = false;

  for (const item of projectItems) {
    const line = item.text.trim();
    if (!line) continue;

    if (BULLET_LINE_REGEX.test(line)) {
      if (current) {
        const text = line.replace(BULLET_LINE_REGEX, "").trim();
        current.description = current.description
          ? `${current.description} ${text}`
          : text;
        expectingWrappedContinuation = !/[.!?]$/.test(line);
      }
      continue;
    }

    if (/^(Stack|Tech\s*Stack)\s*:/i.test(line)) {
      if (current) {
        const rest = line.replace(/^(Stack|Tech\s*Stack)\s*:\s*/i, "");
        const urlMatch = rest.match(
          /(https?:\/\/\S+|github\.com\/\S+|[\w.-]+\.vercel\.app\S*)/i
        );
        if (urlMatch) current.url = urlMatch[0];
        const stackTokens = rest
          .replace(/(https?:\/\/\S+|github\.com\/\S+|[\w.-]+\.vercel\.app\S*)/gi, "")
          .split(/[·,|•—]/)
          .map((s) => s.trim())
          .filter(
            (s) =>
              s.length >= 2 &&
              s.length <= 32 &&
              !/^scroll-driven/i.test(s)
          );
        current.stack.push(...stackTokens);
        expectingWrappedContinuation = /[·,&-]$/.test(line);
      }
      continue;
    }

    if (/^(github\.com\/|https?:\/\/)/i.test(line) && line.split(/\s+/).length === 1) {
      if (current && !current.url) current.url = line;
      expectingWrappedContinuation = false;
      continue;
    }

    if (expectingWrappedContinuation || /^[a-z0-9]/.test(line)) {
      if (current) {
        current.description = current.description
          ? `${current.description} ${line}`
          : line;
        expectingWrappedContinuation = !/[.!?]$/.test(line);
      }
      continue;
    }

    // New project header line (e.g. "EventPulse Enterprise — Microservices...")
    const name = line.split(/\s*[—–|]\s*/)[0]?.trim() ?? line;
    if (name.length >= 2 && name.length <= 70) {
      current = {
        name,
        stack: [],
        description: "",
        url: "",
        sourceSnippet: line,
      };
      projects.push(current);
      expectingWrappedContinuation = false;
    }
  }

  return projects;
}

function extractActivities(
  activityItems: { lineNum: number; text: string }[]
): ActivityItem[] {
  const activities: ActivityItem[] = [];
  let current: ActivityItem | null = null;

  for (const item of activityItems) {
    const line = item.text.trim();
    if (!line) continue;

    const isSentenceContinuation =
      current !== null &&
      !/\b(19\d{2}|20\d{2})\b/.test(line) &&
      !/[—–|]/.test(line) &&
      (line.split(/\s+/).length >= 8 || /[.!?]$/.test(line));

    if (BULLET_LINE_REGEX.test(line) || /^[a-z]/.test(line) || isSentenceContinuation) {
      if (current) {
        const clean = line.replace(BULLET_LINE_REGEX, "").trim();
        current.description = current.description
          ? `${current.description} ${clean}`
          : clean;
      }
      continue;
    }

    const yearMatch = line.match(/\b(19\d{2}|20\d{2})\b/);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const withoutYear = yearMatch ? line.replace(yearMatch[0], "").trim() : line;
    const parts = withoutYear
      .split(/\s*[—–|]\s*|\s+at\s+/i)
      .map((p) => p.replace(/,\s*$/, "").trim())
      .filter(Boolean);

    current = {
      title: parts[0] ?? withoutYear,
      organization: parts.slice(1).join(", "),
      year,
      description: "",
      confidence: "high",
      sourceSnippet: line,
    };
    activities.push(current);
  }

  return activities;
}

function extractSkills(
  text: string,
  skillItems: { lineNum: number; text: string }[]
): string[] {
  const found = new Set<string>();
  for (const skill of KNOWN_SKILLS) {
    if (matchKeyword(text, skill)) {
      found.add(skill);
    }
  }
  for (const item of skillItems) {
    const clean = item.text.replace(/^[A-Za-z\s&]+:\s*/, "");
    for (const token of clean.split(/[,|•·/]/)) {
      const t = token.trim();
      if (t.length >= 2 && t.length <= 28 && !/\d{4}/.test(t)) {
        if (t.split(/\s+/).length <= 3) {
          found.add(t);
        }
      }
    }
  }
  return Array.from(found).slice(0, 24);
}

function extractInterests(
  text: string,
  interestItems: { lineNum: number; text: string }[]
): string[] {
  const found: string[] = [];
  if (interestItems.length > 0) {
    interestItems
      .map((i) => i.text)
      .join(",")
      .split(/[,|;]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 40)
      .forEach((s) => found.push(s));
  }
  const interestLine = text.match(
    /(?:interests|focus|passionate about)\s*[:\-]\s*([^\n]+)/i
  );
  if (interestLine?.[1]) {
    interestLine[1]
      .split(/[,|;]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 40)
      .forEach((s) => found.push(s));
  }
  return Array.from(new Set(found)).slice(0, 8);
}

export function parseCvWithDiagnostics(text: string): ParsedCvDiagnostics {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !/^[\s\-_=─━~·*|.]{3,}$/.test(l));

  const { buckets, spans } = splitIntoSections(lines);
  const cityResult = extractCity(buckets.header);
  const education = extractEducation(buckets.education);
  const roles = extractRoles(buckets.experience);
  const projects = extractProjects(buckets.projects);
  const activities = extractActivities(buckets.activities);
  const skills = extractSkills(text, buckets.skills);

  const sectorSet = new Set<string>();
  for (const role of roles) {
    if (role.sector) sectorSet.add(role.sector);
  }
  for (const sector of KNOWN_SECTORS) {
    if (matchKeyword(text, sector)) {
      sectorSet.add(sector);
    }
  }

  return {
    lines,
    sections: spans,
    profile: {
      name: extractName(buckets.header.map((h) => h.text)),
      email: extractEmail(text),
      city: cityResult.city,
      cityConfidence: cityResult.confidence,
      citySourceSnippet: cityResult.sourceSnippet,
      education,
      skills,
      roles,
      projects,
      activities,
      targetSectors: Array.from(sectorSet),
      interests: extractInterests(text, buckets.interests),
    },
  };
}

/**
 * Deterministic, structure-aware CV parser backed by curated Indian institutions
 * and company lookup tables + Fuse.js fuzzy matching.
 */
export function parseCvTextDeterministic(text: string): Partial<UserProfile> {
  return parseCvWithDiagnostics(text).profile;
}
