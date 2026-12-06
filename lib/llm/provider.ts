import type { Founder, OverlapFact, Startup, UserProfile } from "@/lib/schemas";
import { getLLMProvider as getRegistryLLMProvider } from "@/lib/providers";

export type EmailTone = "concise" | "warm" | "direct";

export interface EmailDraftInput {
  user: UserProfile;
  founder: Founder;
  startup: Startup;
  overlaps: OverlapFact[];
  tone: EmailTone;
}

export interface EmailDraftOutput {
  subjects: [string, string];
  body: string;
  providerUsed: "template" | "ollama";
  fallbackReason?: string;
}

export interface LLMProvider {
  readonly name: "template" | "ollama";
  extractProfileFromText(text: string): Promise<Partial<UserProfile>>;
  draftOutreachEmail(input: EmailDraftInput): Promise<EmailDraftOutput>;
}

export function getLLMProvider(override?: "template" | "ollama"): LLMProvider {
  return getRegistryLLMProvider(override);
}
