import { z } from "zod";

export const StagePreferenceEnum = z.enum(["seed", "seriesA", "seriesB", "any"]);
export type StagePreference = z.infer<typeof StagePreferenceEnum>;

export const StartupStageEnum = z.enum([
  "preSeed",
  "seed",
  "seriesA",
  "seriesB",
  "seriesC+",
  "growth",
]);
export type StartupStage = z.infer<typeof StartupStageEnum>;

export const FieldConfidenceEnum = z.enum(["high", "low"]);
export type FieldConfidence = z.infer<typeof FieldConfidenceEnum>;

export const EducationSchema = z.object({
  college: z.string().trim(),
  degree: z.string().trim(),
  gradYear: z.union([z.number().int().min(1950).max(2035), z.null()]).default(null),
  startYear: z.union([z.number().int().min(1950).max(2035), z.null()]).optional(),
  endYear: z.union([z.number().int().min(1950).max(2035), z.null()]).optional(),
  confidence: FieldConfidenceEnum.optional(),
  sourceSnippet: z.string().optional(),
});
export type Education = z.infer<typeof EducationSchema>;

export const RoleSchema = z.object({
  company: z.string().trim(),
  title: z.string().trim(),
  sector: z.string().trim().default(""),
  years: z.union([z.number().min(0).max(60), z.null()]).default(null),
  start: z.string().nullable().optional(),
  end: z.string().nullable().optional(),
  confidence: FieldConfidenceEnum.optional(),
  sourceSnippet: z.string().optional(),
});
export type Role = z.infer<typeof RoleSchema>;

export const ProjectItemSchema = z.object({
  name: z.string().trim(),
  stack: z.array(z.string().trim()).default([]),
  description: z.string().trim().default(""),
  url: z.string().trim().default(""),
  sourceSnippet: z.string().optional(),
});
export type ProjectItem = z.infer<typeof ProjectItemSchema>;

export const ActivityItemSchema = z.object({
  title: z.string().trim(),
  organization: z.string().trim().default(""),
  year: z.union([z.number().int().min(1950).max(2035), z.null()]).default(null),
  description: z.string().trim().default(""),
  confidence: FieldConfidenceEnum.optional(),
  sourceSnippet: z.string().optional(),
});
export type ActivityItem = z.infer<typeof ActivityItemSchema>;

export const UserProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Valid email required").or(z.literal("")),
  city: z.string().trim().default(""),
  cityConfidence: FieldConfidenceEnum.optional(),
  citySourceSnippet: z.string().optional(),
  education: z.array(EducationSchema).default([]),
  skills: z.array(z.string().trim().min(1)).default([]),
  interests: z.array(z.string().trim().min(1)).default([]),
  targetSectors: z.array(z.string().trim().min(1)).default([]),
  stagePreference: z.array(StagePreferenceEnum).default(["any"]),
  roles: z.array(RoleSchema).default([]),
  projects: z.array(ProjectItemSchema).optional(),
  activities: z.array(ActivityItemSchema).optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const HttpUrlSchema = z
  .string()
  .trim()
  .refine(
    (u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    {
      message: "Must be a valid http:// or https:// URL",
    }
  );

export const StartupSchema = z.object({
  id: z.string().trim().min(1, "Startup id is required"),
  name: z.string().trim().min(1, "Startup name is required"),
  domain: z.string().trim().min(1, "Startup domain is required"),
  oneLiner: z.string().trim().min(1, "oneLiner is required"),
  sector: z.string().trim().min(1, "sector is required"),
  stage: StartupStageEnum,
  city: z.string().trim().min(1, "city is required"),
  primaryCity: z.string().trim().min(1).optional(),
  cities: z.array(z.string().trim().min(1)).default([]),
  foundedYear: z.number().int().min(1990).max(2035).nullable().default(null),
  fundingNote: z.string().trim().nullable().default(null),
  techStack: z.array(z.string().trim().min(1)).default([]),
  hiringSignal: z.string().trim().nullable().default(null),
  whyInteresting: z.string().trim().nullable().default(null),
  sourceUrls: z
    .array(HttpUrlSchema)
    .min(1, "Startup must have at least one valid sourceUrl"),
});
export type Startup = z.infer<typeof StartupSchema>;

export const EmailStatusEnum = z.enum(["verified", "risky", "unknown"]);
export type EmailStatus = z.infer<typeof EmailStatusEnum>;

export const EmailEvidenceItemSchema = z.object({
  source: z.string().min(1),
  method: z.string().min(1),
  detail: z.string().default(""),
  contribution: z.number().min(-1).max(1).default(0),
});
export type EmailEvidenceItem = z.infer<typeof EmailEvidenceItemSchema>;

export const ProfileCompletenessEnum = z.enum(["complete", "partial"]);
export type ProfileCompleteness = z.infer<typeof ProfileCompletenessEnum>;

export const FounderSchema = z.object({
  id: z.string().trim().min(1, "Founder id is required"),
  startupId: z.string().trim().min(1, "startupId is required"),
  name: z.string().trim().min(1, "Founder name is required"),
  title: z.string().trim().nullable().default(null),
  titleIsFallback: z.boolean().default(false),
  college: z.string().trim().nullable().default(null),
  pastCompanies: z.array(z.string().trim().min(1)).default([]),
  bio: z.string().trim().nullable().default(null),
  linkedinUrl: HttpUrlSchema.or(z.literal("")).nullable().default(null),
  twitterUrl: HttpUrlSchema.or(z.literal("")).nullable().default(null),
  email: z.string().trim().email().or(z.literal("")).nullable().default(null),
  emailStatus: EmailStatusEnum.default("unknown"),
  emailConfidence: z.number().min(0).max(1).default(0),
  emailEvidence: z.string().trim().nullable().default(null),
  emailEvidenceItems: z.array(EmailEvidenceItemSchema).default([]),
  lastVerifiedAt: z.string().nullable().default(null),
  profileCompleteness: ProfileCompletenessEnum.default("complete"),
  missingFields: z.array(z.string()).default([]),
  sourceUrls: z
    .array(HttpUrlSchema)
    .min(1, "Founder must have at least one valid sourceUrl"),
});
export type Founder = z.infer<typeof FounderSchema>;

export const OverlapTypeEnum = z.enum([
  "college",
  "pastCompany",
  "sector",
  "skill",
  "city",
  "stage",
]);
export type OverlapType = z.infer<typeof OverlapTypeEnum>;

export const OverlapFactSchema = z.object({
  type: OverlapTypeEnum,
  userValue: z.string().min(1),
  founderValue: z.string().min(1),
  sourceUrl: HttpUrlSchema,
});
export type OverlapFact = z.infer<typeof OverlapFactSchema>;

export const MatchSchema = z.object({
  userId: z.string().min(1),
  founderId: z.string().min(1),
  score: z.number().min(0).max(100),
  scoreBreakdown: z.record(z.string(), z.number()),
  reasons: z.array(z.string()).max(3),
  overlapFacts: z.array(OverlapFactSchema),
});
export type Match = z.infer<typeof MatchSchema>;

export const ProfileFieldClaimSchema = z.object({
  kind: z.literal("profileField"),
  field: z.string().min(1),
  value: z.string().min(1),
});
export type ProfileFieldClaim = z.infer<typeof ProfileFieldClaimSchema>;

export const ClaimEntrySchema = z.object({
  sentence: z.string().min(1),
  supportedBy: z.union([OverlapFactSchema, ProfileFieldClaimSchema]).nullable(),
});
export type ClaimEntry = z.infer<typeof ClaimEntrySchema>;

export const OutreachStatusEnum = z.enum([
  "drafted",
  "testSent",
  "replied",
  "followUpDue",
  "closed",
]);
export type OutreachStatus = z.infer<typeof OutreachStatusEnum>;

export const OutreachSchema = z.object({
  id: z.string().min(1),
  founderId: z.string().min(1),
  subject: z.string().trim().min(1),
  body: z.string().trim().min(1),
  claimsMap: z.array(ClaimEntrySchema),
  status: OutreachStatusEnum.default("drafted"),
  lastActionAt: z.string().min(1),
  followUpAt: z.string().nullable().default(null),
  previewUrl: z.string().nullable().default(null),
  notes: z.string().default(""),
});
export type Outreach = z.infer<typeof OutreachSchema>;

export const VerifiedEmailRecordSchema = z.object({
  founderId: z.string().min(1),
  address: z.string().trim().email().or(z.literal("")),
  status: EmailStatusEnum,
  confidenceScore: z.number().min(0).max(1),
  evidence: z.array(EmailEvidenceItemSchema).default([]),
  checkedAt: z.string().min(1),
});
export type VerifiedEmailRecord = z.infer<typeof VerifiedEmailRecordSchema>;

export const VerifiedEmailsBundleSchema = z.object({
  generatedAt: z.string(),
  records: z.array(VerifiedEmailRecordSchema),
});
export type VerifiedEmailsBundle = z.infer<typeof VerifiedEmailsBundleSchema>;

export const SeedBundleSchema = z.object({
  generatedAt: z.string(),
  isSampleData: z.boolean(),
  startups: z.array(StartupSchema).min(1),
  founders: z.array(FounderSchema).min(1),
});
export type SeedBundle = z.infer<typeof SeedBundleSchema>;
