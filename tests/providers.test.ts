import { afterEach, describe, expect, it } from "vitest";
import {
  getAppMode,
  getLLMProvider,
  getMailer,
  getProviderDiagnostics,
} from "@/lib/providers";

describe("provider selection by APP_MODE", () => {
  const originalMode = process.env.APP_MODE;

  afterEach(() => {
    if (originalMode === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = originalMode;
  });

  it("defaults to hosted mode with TemplateProvider and Ethereal mailer", () => {
    delete process.env.APP_MODE;
    expect(getAppMode()).toBe("hosted");
    expect(getLLMProvider("ollama").name).toBe("template"); // hosted blocks Ollama
    expect(getMailer().mode).toBe("hosted");
    expect(getProviderDiagnostics().llmProvider).toBe("template");
  });

  it("selects OllamaProvider and SMTP mailer when APP_MODE=full", () => {
    process.env.APP_MODE = "full";
    expect(getAppMode()).toBe("full");
    expect(getLLMProvider().name).toBe("ollama");
    expect(getLLMProvider("template").name).toBe("template");
    expect(getMailer().mode).toBe("full");
    expect(getProviderDiagnostics().mailer).toBe("smtp");
  });
});
