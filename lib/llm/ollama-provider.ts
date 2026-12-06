import { z } from "zod";
import { enforceWordLimit, pickTopOverlaps } from "@/lib/llm/template-provider";
import type {
  EmailDraftInput,
  EmailDraftOutput,
  LLMProvider,
} from "@/lib/llm/provider";
import type { UserProfile } from "@/lib/schemas";

const OllamaProfileSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  city: z.string().optional(),
  skills: z.array(z.string()).optional(),
  interests: z.array(z.string()).optional(),
  targetSectors: z.array(z.string()).optional(),
  education: z
    .array(
      z.object({
        college: z.string(),
        degree: z.string().default(""),
        gradYear: z.number().nullable().optional(),
      })
    )
    .optional(),
  roles: z
    .array(
      z.object({
        company: z.string(),
        title: z.string().default(""),
        sector: z.string().default(""),
        years: z.number().nullable().optional(),
      })
    )
    .optional(),
});

const OllamaEmailSchema = z.object({
  subjects: z.tuple([z.string().min(1), z.string().min(1)]),
  body: z.string().min(10),
});

export class OllamaProvider implements LLMProvider {
  readonly name = "ollama" as const;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(private readonly fallback: LLMProvider) {
    this.baseUrl = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
    this.model = process.env.OLLAMA_MODEL || "llama3.2:1b";
  }

  private async resolveModel(): Promise<string> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return this.model;
      const data = (await res.json()) as { models?: { name: string }[] };
      const installed = data.models?.map((m) => m.name) ?? [];
      if (installed.length === 0) return this.model;
      if (installed.includes(this.model)) return this.model;
      return installed[0];
    } catch {
      return this.model;
    }
  }

  private async generateJson(prompt: string): Promise<unknown> {
    const activeModel = await this.resolveModel();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(`${this.baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: activeModel,
          prompt,
          format: "json",
          stream: false,
        }),
      });
      if (!res.ok) {
        throw new Error(`Ollama returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as { response?: string };
      if (!data.response) {
        throw new Error("Ollama returned empty response");
      }
      return JSON.parse(data.response);
    } finally {
      clearTimeout(timer);
    }
  }

  async extractProfileFromText(text: string): Promise<Partial<UserProfile>> {
    const baseline = await this.fallback.extractProfileFromText(text);
    try {
      const raw = await this.generateJson(
        [
          "Extract structured candidate fields from this CV text as JSON.",
          "Return keys: name, email, city, skills[], interests[], targetSectors[], education[{college, degree, gradYear}], roles[{company, title, sector, years}].",
          "Never invent facts not present in the CV text.",
          "",
          text.slice(0, 6000),
        ].join("\n")
      );
      const parsed = OllamaProfileSchema.safeParse(raw);
      if (!parsed.success) return baseline;
      const d = parsed.data;
      return {
        name: d.name || baseline.name,
        email: d.email || baseline.email,
        city: d.city || baseline.city,
        skills: d.skills?.length ? d.skills : baseline.skills,
        interests: d.interests?.length ? d.interests : baseline.interests,
        targetSectors: d.targetSectors?.length
          ? d.targetSectors
          : baseline.targetSectors,
        education: d.education?.length
          ? d.education.map((e) => ({
              college: e.college,
              degree: e.degree ?? "",
              gradYear: e.gradYear ?? null,
            }))
          : baseline.education,
        roles: d.roles?.length
          ? d.roles.map((r) => ({
              company: r.company,
              title: r.title ?? "",
              sector: r.sector ?? "",
              years: r.years ?? null,
            }))
          : baseline.roles,
      };
    } catch {
      return baseline;
    }
  }

  async draftOutreachEmail(input: EmailDraftInput): Promise<EmailDraftOutput> {
    const topOverlaps = pickTopOverlaps(input.overlaps, 2);
    try {
      const raw = await this.generateJson(
        [
          "Write a cold outreach email under 115 words as JSON: { \"subjects\": [\"...\", \"...\"], \"body\": \"...\" }.",
          `Tone: ${input.tone}.`,
          "HARD RULES: Use ONLY the verified facts below. Never invent mutual contacts, shared history, or generic compliments.",
          "If founder.titleIsFallback is true, NEVER quote a specific role title (like CEO/CTO); say 'co-founder of <startup>' only. NEVER mention or guess any missingFields.",
          JSON.stringify({
            candidate: {
              name: input.user.name,
              city: input.user.city,
              skills: input.user.skills.slice(0, 5),
              roles: input.user.roles.slice(0, 2),
              education: input.user.education.slice(0, 2),
            },
            founder: {
              name: input.founder.name,
              title: input.founder.titleIsFallback
                ? `co-founder of ${input.startup.name}`
                : input.founder.title,
              titleIsFallback: input.founder.titleIsFallback,
              missingFields: input.founder.missingFields,
            },
            startup: {
              name: input.startup.name,
              sector: input.startup.sector,
              hiringSignal: input.startup.hiringSignal,
            },
            verifiedOverlaps: topOverlaps,
          }),
        ].join("\n")
      );
      const parsed = OllamaEmailSchema.safeParse(raw);
      if (!parsed.success) {
        const fb = await this.fallback.draftOutreachEmail(input);
        return { ...fb, fallbackReason: "Ollama JSON failed validation" };
      }
      return {
        subjects: parsed.data.subjects,
        body: enforceWordLimit(parsed.data.body, 118),
        providerUsed: "ollama",
      };
    } catch (err) {
      const fb = await this.fallback.draftOutreachEmail(input);
      return {
        ...fb,
        fallbackReason:
          err instanceof Error ? err.message : "Ollama unavailable; used TemplateProvider",
      };
    }
  }
}
