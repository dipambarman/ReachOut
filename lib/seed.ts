import rawSeed from "@/data/seed.json";
import rawVerifiedEmails from "@/data/founder-emails.verified.json";
import {
  SeedBundleSchema,
  VerifiedEmailsBundleSchema,
  type Founder,
  type SeedBundle,
  type Startup,
} from "@/lib/schemas";

let cachedSeed: SeedBundle | null = null;

export function getSeedData(): SeedBundle {
  if (!cachedSeed) {
    const base = SeedBundleSchema.parse(rawSeed);
    const verified = VerifiedEmailsBundleSchema.safeParse(rawVerifiedEmails);
    const verifiedMap = new Map(
      (verified.success ? verified.data.records : []).map((r) => [
        r.founderId,
        r,
      ])
    );

    const mergedFounders = base.founders.map((f) => {
      const rec = verifiedMap.get(f.id);
      if (!rec) return f;
      return {
        ...f,
        email: rec.address || f.email,
        emailStatus: rec.status,
        emailConfidence: rec.confidenceScore,
        emailEvidenceItems:
          rec.evidence.length > 0 ? rec.evidence : f.emailEvidenceItems,
        lastVerifiedAt: rec.checkedAt,
      };
    });

    cachedSeed = {
      ...base,
      founders: mergedFounders,
    };
  }
  return cachedSeed;
}

export function getStartupById(startupId: string): Startup | undefined {
  return getSeedData().startups.find((s) => s.id === startupId);
}

export function getFounderById(founderId: string): Founder | undefined {
  return getSeedData().founders.find((f) => f.id === founderId);
}

export function getFounderWithStartup(founderId: string): {
  founder: Founder;
  startup: Startup;
} | null {
  const seed = getSeedData();
  const founder = seed.founders.find((f) => f.id === founderId);
  if (!founder) return null;
  const startup = seed.startups.find((s) => s.id === founder.startupId);
  if (!startup) return null;
  return { founder, startup };
}
