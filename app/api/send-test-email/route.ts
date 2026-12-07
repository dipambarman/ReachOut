import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runClaimsCheck } from "@/lib/claims-check";
import { scoreFounderMatch } from "@/lib/matching";
import { getAppMode, getMailer } from "@/lib/providers";
import {
  InvalidJsonError,
  PayloadTooLargeError,
  getClientIp,
  parseJsonWithLimit,
} from "@/lib/request-limits";
import { ClaimEntrySchema, UserProfileSchema } from "@/lib/schemas";
import { getFounderWithStartup } from "@/lib/seed";
import {
  RateLimitError,
  SendGuardError,
  checkRateLimit,
} from "@/lib/send-guard";

const MAX_SEND_BODY_BYTES = 64_000;
const SEND_RATE_LIMIT_PER_HOUR = 5;
const STATUS_RATE_LIMIT_PER_HOUR = 60;

const SendTestRequestSchema = z.object({
  user: UserProfileSchema,
  founderId: z.string().trim().min(1).max(100),
  to: z
    .string()
    .trim()
    .email("Valid test recipient email required")
    .max(254)
    .optional(),
  subject: z.string().trim().min(1, "Subject is required").max(200),
  body: z.string().trim().min(1, "Body is required").max(5_000),
  claimsMap: z.array(ClaimEntrySchema).max(50).optional(),
});

export async function GET(req: NextRequest) {
  try {
    checkRateLimit(
      getClientIp(req),
      Date.now(),
      STATUS_RATE_LIMIT_PER_HOUR,
      "send-test-email-status"
    );
    return NextResponse.json({
      mode: getAppMode(),
      recipientLocked: true,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    return NextResponse.json(
      { error: "Unable to check delivery status." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const mode = getAppMode();
    if (mode === "hosted") {
      checkRateLimit(
        getClientIp(req),
        Date.now(),
        SEND_RATE_LIMIT_PER_HOUR,
        "send-test-email"
      );
    }

    const json = await parseJsonWithLimit(req, MAX_SEND_BODY_BYTES);
    const parsed = SendTestRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid send payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { user, founderId, to, subject, body } = parsed.data;
    const record = getFounderWithStartup(founderId);
    if (!record) {
      return NextResponse.json({ error: "Founder not found" }, { status: 404 });
    }

    if (mode === "full" && !to) {
      return NextResponse.json(
        { error: "Test recipient email is required in full mode." },
        { status: 400 }
      );
    }

    // Recompute claims verification strictly on the server (never trust client claimsMap)
    const match = scoreFounderMatch(user, record.founder, record.startup);
    const verifiedClaims = runClaimsCheck(
      body,
      user,
      record.founder,
      record.startup,
      match.overlapFacts
    );
    const unsupported = verifiedClaims.filter((c) => c.supportedBy === null);
    if (unsupported.length > 0) {
      return NextResponse.json(
        {
          error: `Blocked send: ${unsupported.length} unsupported claim(s) must be removed or grounded first.`,
          claimsMap: verifiedClaims,
        },
        { status: 400 }
      );
    }

    const mailer = getMailer();
    // In hosted mode, ignore any client-supplied `to` and choose the server's active sandbox inbox
    const resolvedRecipient =
      mode === "hosted" ? await mailer.getAllowedRecipient() : to!;

    if (!resolvedRecipient) {
      console.error("[send-test-email] Sandbox recipient unavailable");
      return NextResponse.json(
        { error: "Failed to deliver test email. Please try again later." },
        { status: 500 }
      );
    }

    const result = await mailer.sendTestMail({
      to: resolvedRecipient,
      subject,
      body,
      intendedFounderName: record.founder.name,
    });

    return NextResponse.json({
      ok: true,
      claimsMap: verifiedClaims,
      ...result,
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
    if (err instanceof SendGuardError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    console.error(
      "[send-test-email] internal error:",
      err instanceof Error ? err.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Failed to deliver test email. Please try again later." },
      { status: 500 }
    );
  }
}
