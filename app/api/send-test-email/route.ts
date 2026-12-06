import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAppMode, getMailer } from "@/lib/providers";
import { ClaimEntrySchema } from "@/lib/schemas";
import { getFounderById } from "@/lib/seed";
import {
  RateLimitError,
  SendGuardError,
  checkRateLimit,
} from "@/lib/send-guard";

const SendTestRequestSchema = z.object({
  founderId: z.string().min(1),
  to: z.string().email("Valid test recipient email required"),
  subject: z.string().trim().min(1, "Subject is required"),
  body: z.string().trim().min(1, "Body is required"),
  claimsMap: z.array(ClaimEntrySchema).min(1),
});

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET() {
  const mode = getAppMode();
  const mailer = getMailer();
  const allowedRecipient = await mailer.getAllowedRecipient();

  return NextResponse.json({
    mode,
    testEmailConfigured: Boolean(allowedRecipient),
    testEmailTo: allowedRecipient,
    smtpHost:
      mode === "hosted"
        ? "smtp.ethereal.email (runtime test inbox)"
        : process.env.SMTP_HOST || "localhost",
    smtpPort: mode === "hosted" ? 587 : Number(process.env.SMTP_PORT || "1025"),
  });
}

export async function POST(req: NextRequest) {
  try {
    const mode = getAppMode();
    if (mode === "hosted") {
      checkRateLimit(getClientIp(req));
    }

    const json = await req.json();
    const parsed = SendTestRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid send payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { founderId, to, subject, body, claimsMap } = parsed.data;
    const unsupported = claimsMap.filter((c) => c.supportedBy === null);
    if (unsupported.length > 0) {
      return NextResponse.json(
        {
          error: `Blocked send: ${unsupported.length} unsupported claim(s) must be removed or grounded first.`,
        },
        { status: 400 }
      );
    }

    const founder = getFounderById(founderId);
    const mailer = getMailer();
    const result = await mailer.sendTestMail({
      to,
      subject,
      body,
      intendedFounderName: founder?.name,
      intendedFounderEmail: founder?.email ?? undefined,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof SendGuardError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `SMTP send failed: ${err.message}`
            : "SMTP send failed.",
      },
      { status: 500 }
    );
  }
}
