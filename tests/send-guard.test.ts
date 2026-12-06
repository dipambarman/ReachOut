import { describe, expect, it, vi } from "vitest";
import {
  HostedEtherealMailer,
  RateLimitError,
  SendGuardError,
  assertAllowedRecipientForMode,
  assertAllowedTestRecipient,
  checkRateLimit,
  resetRateLimitForTests,
  sendTestEmail,
} from "@/lib/send-guard";

describe("send guard in both hosted and full modes", () => {
  it("full mode: throws when TEST_RECIPIENT is missing or placeholder", () => {
    expect(() =>
      assertAllowedTestRecipient("someone@example.com", undefined)
    ).toThrow(SendGuardError);

    expect(() =>
      assertAllowedTestRecipient(
        "your-test-inbox@example.com",
        "your-test-inbox@example.com"
      )
    ).toThrow(SendGuardError);
  });

  it("full mode: throws when recipient differs from TEST_RECIPIENT", () => {
    expect(() =>
      assertAllowedTestRecipient(
        "founder@startup.in",
        "demo@mailpit.local"
      )
    ).toThrow(SendGuardError);
  });

  it("hosted mode: forces recipient to Ethereal inbox and rejects any other address", () => {
    expect(() =>
      assertAllowedRecipientForMode({
        mode: "hosted",
        recipient: "founder@startup.in",
        allowedAddress: "ethereal-user@ethereal.email",
      })
    ).toThrow(SendGuardError);

    expect(
      assertAllowedRecipientForMode({
        mode: "hosted",
        recipient: " ETHEREAL-USER@ethereal.email ",
        allowedAddress: "ethereal-user@ethereal.email",
      })
    ).toBe("ethereal-user@ethereal.email");
  });

  it("full mode: allows matching TEST_RECIPIENT and invokes transporter", async () => {
    const sendMail = vi.fn().mockResolvedValue({
      messageId: "msg-123",
      accepted: ["demo@mailpit.local"],
    });

    const prev = process.env.TEST_RECIPIENT;
    process.env.TEST_RECIPIENT = "demo@mailpit.local";

    try {
      const result = await sendTestEmail({
        mode: "full",
        to: " DEMO@mailpit.local ",
        subject: "Test Outreach",
        body: "Hello from Reachout",
        transporter: { sendMail } as unknown as Parameters<
          typeof sendTestEmail
        >[0]["transporter"],
      });

      expect(result.deliveredTo).toBe("demo@mailpit.local");
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0][0].to).toBe("demo@mailpit.local");
    } finally {
      if (prev === undefined) delete process.env.TEST_RECIPIENT;
      else process.env.TEST_RECIPIENT = prev;
    }
  });

  it("hosted mode: enforces per-IP hourly rate limit", () => {
    resetRateLimitForTests();
    const now = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      checkRateLimit("203.0.113.1", now + i * 1000, 5);
    }
    expect(() => checkRateLimit("203.0.113.1", now + 6000, 5)).toThrow(
      RateLimitError
    );
    expect(new HostedEtherealMailer().mode).toBe("hosted");
  });
});
