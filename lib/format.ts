import type { Founder, Startup } from "@/lib/schemas";

const MISSING_FIELD_LABELS: Record<string, string> = {
  founderTitle: "Verified founder title",
  founderCollege: "College / University",
  founderPastCompanies: "Past companies",
  founderBio: "Founder bio",
  techStack: "Startup tech stack",
  linkedinUrl: "LinkedIn profile",
  twitterUrl: "X / Twitter profile",
  email: "Business email",
};

export function formatMissingFieldLabel(field: string): string {
  return MISSING_FIELD_LABELS[field] ?? field;
}

export function formatStartupCities(startup: Pick<Startup, "city" | "cities">): string {
  if (startup.cities && startup.cities.length > 0) {
    return startup.cities.join(", ");
  }
  return startup.city || "Location unlisted";
}

export function formatStartupStage(stage: Startup["stage"]): string {
  return stage === "unknown" ? "Stage unlisted" : stage;
}

export function formatFounderTitle(founder: Pick<Founder, "title">): string {
  return founder.title ?? "Role not listed";
}
