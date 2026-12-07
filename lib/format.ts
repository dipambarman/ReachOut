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

export function formatEmailBasis(
  founder: Pick<Founder, "emailStatus" | "emailEvidenceItems" | "email">
): string {
  const methods = new Set(founder.emailEvidenceItems.map((e) => e.method));
  if (methods.has("smtpRcpt")) {
    const smtpItem = founder.emailEvidenceItems.find((e) => e.method === "smtpRcpt");
    if (smtpItem && smtpItem.contribution > 0) {
      return smtpItem.source.toLowerCase().includes("google")
        ? "Mailbox accepted by Google MX"
        : "Mailbox accepted by MX";
    }
  }
  if (methods.has("publicPageDirect")) {
    return "Published on company site";
  }
  if (methods.has("githubCommitAuthor")) {
    return "GitHub commit metadata";
  }
  if (methods.has("npmMaintainerMetadata") || methods.has("pypiMaintainerMetadata")) {
    return "Package registry metadata";
  }
  if (methods.has("smtpCatchAll")) {
    return "Catch-all domain";
  }
  if (methods.has("smtpPolicyBlocked")) {
    return "Probe blocked";
  }
  if (methods.has("companyPatternInference")) {
    return "Company email pattern";
  }
  if (founder.emailStatus === "unknown" && !founder.email) {
    return founder.emailEvidenceItems.length === 0 ? "Domain unlisted" : "Unverified";
  }
  return founder.emailStatus === "verified"
    ? "Verified source"
    : founder.emailStatus === "risky"
      ? "Pattern inferred"
      : "Unverified";
}
