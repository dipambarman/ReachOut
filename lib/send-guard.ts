import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { AppMode } from "@/lib/providers";

export class SendGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendGuardError";
  }
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitError";
  }
}

const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_SENDS_PER_HOUR = 5;
const sendTimestampsByIp = new Map<string, number[]>();

export function checkRateLimit(
  ip: string,
  now = Date.now(),
  limit = MAX_SENDS_PER_HOUR,
  scope = "send-test-email"
): void {
  const cleanIp = ip.trim() || "unknown";
  const key = `${scope}:${cleanIp}`;
  const recent = (sendTimestampsByIp.get(key) ?? []).filter(
    (ts) => now - ts < RATE_WINDOW_MS
  );
  if (recent.length >= limit) {
    throw new RateLimitError(
      `Rate limit exceeded for ${scope}: max ${limit} requests per hour per IP.`
    );
  }
  recent.push(now);
  sendTimestampsByIp.set(key, recent);
}

export function resetRateLimitForTests(): void {
  sendTimestampsByIp.clear();
}

/**
 * HARD GUARD:
 * - In hosted mode: recipient MUST match the active Ethereal test inbox.
 * - In full mode: recipient MUST match TEST_RECIPIENT (or TEST_EMAIL_TO).
 */
export function assertAllowedRecipientForMode(params: {
  mode: AppMode;
  recipient: string;
  allowedAddress?: string;
}): string {
  const { mode, recipient } = params;
  const target = (recipient ?? "").trim().toLowerCase();

  if (mode === "hosted") {
    const etherealInbox = (params.allowedAddress ?? "").trim().toLowerCase();
    if (!etherealInbox) {
      throw new SendGuardError(
        "Hosted Ethereal test inbox is unavailable. Refusing to send."
      );
    }
    if (!target || target !== etherealInbox) {
      throw new SendGuardError(
        `Hosted send guard blocked "${recipient || "(empty)"}": recipient is forced to the Ethereal test inbox (${etherealInbox}).`
      );
    }
    return etherealInbox;
  }

  const configured = (
    params.allowedAddress ??
    process.env.TEST_RECIPIENT ??
    process.env.TEST_EMAIL_TO ??
    ""
  )
    .trim()
    .toLowerCase();

  if (!configured || configured === "your-test-inbox@example.com") {
    throw new SendGuardError(
      "TEST_RECIPIENT (or TEST_EMAIL_TO) is not configured to a real test inbox. Refusing to send."
    );
  }

  if (!target || target !== configured) {
    throw new SendGuardError(
      `Send guard blocked recipient "${recipient || "(empty)"}": only TEST_RECIPIENT (${configured}) is allowed.`
    );
  }

  return configured;
}

/**
 * Backward-compatible helper used in unit tests and full-mode guards.
 */
export function assertAllowedTestRecipient(
  recipient: string,
  configuredTestTo: string | undefined = process.env.TEST_RECIPIENT ||
    process.env.TEST_EMAIL_TO
): string {
  return assertAllowedRecipientForMode({
    mode: "full",
    recipient,
    allowedAddress: configuredTestTo,
  });
}

export interface SendMailInput {
  to: string;
  subject: string;
  body: string;
  intendedFounderName?: string;
  intendedFounderEmail?: string;
  transporter?: Transporter;
}

export interface SendMailResult {
  messageId: string;
  accepted: unknown;
  deliveredTo: string;
  previewUrl: string | null;
  mode: AppMode;
}

export interface Mailer {
  readonly mode: AppMode;
  getAllowedRecipient(): Promise<string | null>;
  sendTestMail(input: SendMailInput): Promise<SendMailResult>;
}

let cachedEtherealAccount: {
  user: string;
  pass: string;
  host: string;
  port: number;
  secure: boolean;
} | null = null;

export function resetEtherealAccountCacheForTests(): void {
  cachedEtherealAccount = null;
}

async function getOrCreateEtherealAccount() {
  if (cachedEtherealAccount) return cachedEtherealAccount;
  const account = await nodemailer.createTestAccount();
  cachedEtherealAccount = {
    user: account.user,
    pass: account.pass,
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
  };
  return cachedEtherealAccount;
}

export function buildTestBanner(input: SendMailInput, label: string): string {
  return [
    `[REACHOUT ${label} — NEVER SENT TO REAL FOUNDERS]`,
    input.intendedFounderName
      ? `Drafted for founder profile: ${input.intendedFounderName}`
      : null,
    "---",
    "",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export class HostedEtherealMailer implements Mailer {
  readonly mode = "hosted" as const;

  async getAllowedRecipient(): Promise<string | null> {
    try {
      const account = await getOrCreateEtherealAccount();
      return account.user;
    } catch {
      return null;
    }
  }

  async sendTestMail(input: SendMailInput): Promise<SendMailResult> {
    const account = await getOrCreateEtherealAccount();
    const safeRecipient = assertAllowedRecipientForMode({
      mode: "hosted",
      recipient: input.to,
      allowedAddress: account.user,
    });

    const transporter =
      input.transporter ??
      nodemailer.createTransport({
        host: account.host,
        port: account.port,
        secure: account.secure,
        auth: { user: account.user, pass: account.pass },
      });

    const info = await transporter.sendMail({
      from: `"Reachout Hosted Demo" <${account.user}>`,
      to: safeRecipient,
      subject: `[TEST] ${input.subject}`,
      text: `${buildTestBanner(input, "HOSTED ETHEREAL TEST")}${input.body}`,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info) || null;
    return {
      messageId: info.messageId,
      accepted: info.accepted,
      deliveredTo: safeRecipient,
      previewUrl,
      mode: "hosted",
    };
  }
}

export class FullSmtpMailer implements Mailer {
  readonly mode = "full" as const;

  async getAllowedRecipient(): Promise<string | null> {
    const configured = (
      process.env.TEST_RECIPIENT ||
      process.env.TEST_EMAIL_TO ||
      ""
    ).trim();
    if (!configured || configured === "your-test-inbox@example.com") {
      return null;
    }
    return configured;
  }

  async sendTestMail(input: SendMailInput): Promise<SendMailResult> {
    const safeRecipient = assertAllowedRecipientForMode({
      mode: "full",
      recipient: input.to,
    });

    const host = process.env.SMTP_HOST || "localhost";
    const port = Number(process.env.SMTP_PORT || "1025");
    const secure = process.env.SMTP_SECURE === "true";
    const user = process.env.SMTP_USER || "";
    const pass = process.env.SMTP_PASS || "";
    const from = process.env.SMTP_FROM || "Reachout Test <test@localhost>";

    const transporter =
      input.transporter ??
      nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user && pass ? { user, pass } : undefined,
      });

    const info = await transporter.sendMail({
      from,
      to: safeRecipient,
      subject: `[TEST] ${input.subject}`,
      text: `${buildTestBanner(input, "FULL MODE TEST")}${input.body}`,
    });

    return {
      messageId: info.messageId,
      accepted: info.accepted,
      deliveredTo: safeRecipient,
      previewUrl: null,
      mode: "full",
    };
  }
}

export async function sendTestEmail(
  params: SendMailInput & { mode?: AppMode }
) {
  const mailer =
    params.mode === "hosted"
      ? new HostedEtherealMailer()
      : new FullSmtpMailer();
  return mailer.sendTestMail(params);
}
