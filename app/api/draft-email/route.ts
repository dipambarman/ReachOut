import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runClaimsCheck } from "@/lib/claims-check";
import { generateVerifiedOutreachDraft } from "@/lib/email-generator";
import { scoreFounderMatch } from "@/lib/matching";
import { UserProfileSchema } from "@/lib/schemas";
import { getFounderWithStartup } from "@/lib/seed";

const DraftRequestSchema = z.object({
  user: UserProfileSchema,
  founderId: z.string().min(1),
  tone: z.enum(["concise", "warm", "direct"]).default("concise"),
  provider: z.enum(["template", "ollama"]).optional(),
  customBody: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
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

    const draft = await generateVerifiedOutreachDraft({
      user,
      founder: record.founder,
      startup: record.startup,
      tone,
      providerOverride: provider,
    });

    return NextResponse.json(draft);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to draft email.",
      },
      { status: 500 }
    );
  }
}
