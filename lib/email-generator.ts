import { runClaimsCheck } from "@/lib/claims-check";
import { getLLMProvider, type EmailTone } from "@/lib/llm/provider";
import { scoreFounderMatch } from "@/lib/matching";
import type {
  ClaimEntry,
  Founder,
  OverlapFact,
  Startup,
  UserProfile,
} from "@/lib/schemas";

export interface GeneratedOutreachDraft {
  subjects: [string, string];
  body: string;
  wordCount: number;
  overlaps: OverlapFact[];
  claimsMap: ClaimEntry[];
  hasUnsupportedClaims: boolean;
  providerUsed: "template" | "ollama";
  fallbackReason?: string;
}

export async function generateVerifiedOutreachDraft(params: {
  user: UserProfile;
  founder: Founder;
  startup: Startup;
  tone: EmailTone;
  providerOverride?: "template" | "ollama";
}): Promise<GeneratedOutreachDraft> {
  const { user, founder, startup, tone, providerOverride } = params;
  const match = scoreFounderMatch(user, founder, startup);
  const provider = getLLMProvider(providerOverride);

  const draft = await provider.draftOutreachEmail({
    user,
    founder,
    startup,
    overlaps: match.overlapFacts,
    tone,
  });

  const claimsMap = runClaimsCheck(
    draft.body,
    user,
    founder,
    startup,
    match.overlapFacts
  );

  const wordCount = draft.body.trim().split(/\s+/).filter(Boolean).length;

  return {
    subjects: draft.subjects,
    body: draft.body,
    wordCount,
    overlaps: match.overlapFacts,
    claimsMap,
    hasUnsupportedClaims: claimsMap.some((c) => c.supportedBy === null),
    providerUsed: draft.providerUsed,
    fallbackReason: draft.fallbackReason,
  };
}
