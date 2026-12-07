import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runClaimsCheck } from "@/lib/claims-check";
import { generateVerifiedOutreachDraft } from "@/lib/email-generator";
import { scoreFounderMatch } from "@/lib/matching";
import { getAppMode } from "@/lib/providers";
import {
  InvalidJsonError,
  PayloadTooLargeError,
  getClientIp,
  parseJsonWithLimit,
} from "@/lib/request-limits";
import { UserProfileSchema } from "@/lib/schemas";
import { getFounderWithStartup } from "@/lib/seed";
import { RateLimitError, checkRateLimit } from "@/lib/send-guard";

const MAX_DRAFT_BODY_BYTES = 64_000;
const DRAFT_RATE_LIMIT_PER_HOUR = 60;

const DraftRequestSchema = z.object({
  user: UserProfileSchema,
  founderId: z.string().trim().min(1).max(100),
  tone: z.enum(["concise", "warm", "direct"]).default("concise"),
  provider: z.enum(["template", "ollama"]).optional(),
  customBody: z.string().max(5_000, "Email body must be 5,000 characters or fewer.").optional(),
});

export async function POST(req: NextRequest) {
  try {
    checkRateLimit(
      getClientIp(req),
      Date.now(),
      DRAFT_RATE_LIMIT_PER_HOUR,
      "draft-email"
    );

    const json = await parseJsonWithLimit(req, MAX_DRAFT_BODY_BYTES);
    const parsed = DraftRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { user, founderId, tone, provider, customBody } = parsed.data;
    const record = getFounderWithStartup(founderId);
    if (!record) {
      return NextResponse.json({ error: "Founder not found" }, { status: 404 });
    }

    if (typeof customBody === "string") {
      const match = scoreFounderMatch(user, record.founder, record.startup);
      const claimsMap = runClaimsCheck(
        customBody,
        user,
        record.founder,
        record.startup,
        match.overlapFacts
      );
      return NextResponse.json({
        claimsMap,
        hasUnsupportedClaims: claimsMap.some((c) => c.supportedBy === null),
        wordCount: customBody.trim().split(/\s+/).filter(Boolean).length,
      });
    }

    const mode = getAppMode();
    const draft = await generateVerifiedOutreachDraft({
      user,
      founder: record.founder,
      startup: record.startup,
      tone,
      providerOverride: mode === "full" ? provider : undefined,
    });

    return NextResponse.json(draft);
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
      "[draft-email] internal error:",
      err instanceof Error ? err.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Failed to draft email." },
      { status: 500 }
    );
  }
}
