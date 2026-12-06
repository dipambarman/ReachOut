import type { LLMProvider } from "@/lib/llm/provider";
import { OllamaProvider } from "@/lib/llm/ollama-provider";
import { TemplateProvider } from "@/lib/llm/template-provider";
import {
  FullSmtpMailer,
  HostedEtherealMailer,
  type Mailer,
} from "@/lib/send-guard";

export type AppMode = "hosted" | "full";

export function getAppMode(): AppMode {
  return process.env.APP_MODE?.trim().toLowerCase() === "full"
    ? "full"
    : "hosted";
}

/**
 * Provider registry for LLM selection based on APP_MODE:
 * - hosted: strictly TemplateProvider (never calls Ollama or any paid/external LLM API)
 * - full: OllamaProvider (with deterministic TemplateProvider fallback if unreachable)
 */
export function getLLMProvider(override?: "template" | "ollama"): LLMProvider {
  const mode = getAppMode();
  if (mode === "hosted") {
    return new TemplateProvider();
  }
  if (override === "template") {
    return new TemplateProvider();
  }
  return new OllamaProvider(new TemplateProvider());
}

/**
 * Provider registry for Mailer selection based on APP_MODE:
 * - hosted: Ethereal test account created at runtime (forces recipient to Ethereal inbox)
 * - full: Mailpit / configured SMTP (forces recipient to TEST_RECIPIENT / TEST_EMAIL_TO)
 */
export function getMailer(): Mailer {
  return getAppMode() === "full"
    ? new FullSmtpMailer()
    : new HostedEtherealMailer();
}

export interface ProviderDiagnostics {
  mode: AppMode;
  modeLabel: string;
  llmProvider: "template" | "ollama";
  mailer: "ethereal" | "smtp";
  cvExtraction: "browser-pdfjs" | "browser-pdfjs + ollama";
  testRecipientConfigured: boolean;
}

export function getProviderDiagnostics(): ProviderDiagnostics {
  const mode = getAppMode();
  if (mode === "hosted") {
    return {
      mode: "hosted",
      modeLabel: "Mode: Hosted (template + test inbox)",
      llmProvider: "template",
      mailer: "ethereal",
      cvExtraction: "browser-pdfjs",
      testRecipientConfigured: true, // Runtime Ethereal test account
    };
  }

  const configuredRecipient =
    (process.env.TEST_RECIPIENT || process.env.TEST_EMAIL_TO || "").trim();
  const isRealTarget =
    Boolean(configuredRecipient) &&
    configuredRecipient !== "your-test-inbox@example.com";

  return {
    mode: "full",
    modeLabel: "Mode: Full (Ollama + Mailpit)",
    llmProvider: "ollama",
    mailer: "smtp",
    cvExtraction: "browser-pdfjs + ollama",
    testRecipientConfigured: isRealTarget,
  };
}
