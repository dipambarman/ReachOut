import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAppMode, getLLMProvider } from "@/lib/providers";
import {
  InvalidJsonError,
  PayloadTooLargeError,
  getClientIp,
  parseJsonWithLimit,
} from "@/lib/request-limits";
import { RateLimitError, checkRateLimit } from "@/lib/send-guard";

const MAX_CV_BODY_BYTES = 150_000;
const PARSE_CV_RATE_LIMIT_PER_HOUR = 30;

const ParseCvTextSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "No readable text found in CV.")
    .max(100_000, "CV text must be 100,000 characters or fewer."),
  provider: z.enum(["template", "ollama"]).optional(),
});

/**
 * Lightweight CV text-to-profile endpoint (used for AI parsing in full mode).
 * In hosted mode, client-supplied provider overrides are ignored and TemplateProvider is enforced.
 * CV text is processed in-memory and never logged or stored.
 */
export async function POST(req: NextRequest) {
  try {
    checkRateLimit(
      getClientIp(req),
      Date.now(),
      PARSE_CV_RATE_LIMIT_PER_HOUR,
      "parse-cv"
    );

    const json = await parseJsonWithLimit(req, MAX_CV_BODY_BYTES);
    const parsed = ParseCvTextSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid CV text payload." },
        { status: 400 }
      );
    }

    const mode = getAppMode();
    const effectiveOverride =
      mode === "full" ? parsed.data.provider : undefined;
    const provider = getLLMProvider(effectiveOverride);
    const profile = await provider.extractProfileFromText(parsed.data.text);

    return NextResponse.json({
      mode,
      profile,
      providerUsed: provider.name,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    if (err instanceof InvalidJsonError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error(
      "[parse-cv] internal error:",
      err instanceof Error ? err.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Failed to parse CV text." },
      { status: 500 }
    );
  }
}
