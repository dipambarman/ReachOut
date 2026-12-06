import {
  OutreachSchema,
  UserProfileSchema,
  type Outreach,
  type UserProfile,
} from "@/lib/schemas";

const PROFILE_KEY = "reachout:userProfile:v1";
const TRACKER_KEY = "reachout:outreachTracker:v1";
const OPTOUT_KEY = "reachout:optedOutFounders:v1";

export function createEmptyProfile(): UserProfile {
  return {
    id: "local-user-1",
    name: "",
    email: "",
    city: "",
    education: [{ college: "", degree: "", gradYear: null, startYear: null, endYear: null }],
    skills: [],
    interests: [],
    targetSectors: [],
    stagePreference: ["any"],
    roles: [{ company: "", title: "", sector: "", years: null, start: null, end: null }],
    projects: [],
    activities: [],
  };
}

export function createSampleProfile(): UserProfile {
  return {
    id: "local-user-1",
    name: "Riya Sharma",
    email: "riya@example.com",
    city: "Bengaluru",
    education: [{ college: "IIT Bombay", degree: "B.Tech CS", gradYear: 2023 }],
    skills: ["TypeScript", "Next.js", "Node.js", "PostgreSQL", "Python"],
    interests: ["UPI payments", "developer tools", "LLM observability"],
    targetSectors: ["Fintech", "DevTools / AI"],
    stagePreference: ["seed", "seriesA"],
    roles: [
      {
        company: "Razorpay",
        title: "Software Engineer",
        sector: "Fintech",
        years: 2,
        confidence: "high",
      },
    ],
    projects: [],
    activities: [],
  };
}

export function loadUserProfile(): UserProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = UserProfileSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveUserProfile(profile: UserProfile): void {
  if (typeof window === "undefined") return;
  const validated = UserProfileSchema.parse(profile);
  window.localStorage.setItem(PROFILE_KEY, JSON.stringify(validated));
}

export function clearUserProfile(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(PROFILE_KEY);
}

export function loadOutreachList(): Outreach[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TRACKER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => OutreachSchema.safeParse(item))
      .filter((r): r is { success: true; data: Outreach } => r.success)
      .map((r) => r.data);
  } catch {
    return [];
  }
}

export function saveOutreachList(items: Outreach[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TRACKER_KEY, JSON.stringify(items));
}

export function upsertOutreach(entry: Outreach): Outreach[] {
  const validated = OutreachSchema.parse(entry);
  const existing = loadOutreachList();
  const idx = existing.findIndex((item) => item.founderId === validated.founderId);
  const updated =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? validated : item))
      : [validated, ...existing];
  saveOutreachList(updated);
  return updated;
}

export function getOutreachForFounder(founderId: string): Outreach | undefined {
  return loadOutreachList().find((item) => item.founderId === founderId);
}

export function loadOptedOutFounderIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OPTOUT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function optOutAndDeleteFounderData(founderId: string): string[] {
  if (typeof window === "undefined") return [];
  const current = loadOptedOutFounderIds();
  const next = current.includes(founderId) ? current : [...current, founderId];
  window.localStorage.setItem(OPTOUT_KEY, JSON.stringify(next));
  // Also purge any drafted/tracked outreach records for this founder
  const remainingOutreach = loadOutreachList().filter(
    (entry) => entry.founderId !== founderId
  );
  saveOutreachList(remainingOutreach);
  return next;
}

export function restoreOptedOutFounder(founderId: string): string[] {
  if (typeof window === "undefined") return [];
  const next = loadOptedOutFounderIds().filter((id) => id !== founderId);
  window.localStorage.setItem(OPTOUT_KEY, JSON.stringify(next));
  return next;
}

export function clearAllLocalReachoutData(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(PROFILE_KEY);
  window.localStorage.removeItem(TRACKER_KEY);
  window.localStorage.removeItem(OPTOUT_KEY);
}
