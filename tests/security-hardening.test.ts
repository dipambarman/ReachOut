import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as draftEmailPost } from "@/app/api/draft-email/route";
import { POST as parseCvPost } from "@/app/api/parse-cv/route";
import {
  GET as sendTestEmailGet,
  POST as sendTestEmailPost,
} from "@/app/api/send-test-email/route";
import { formatEmailBasis } from "@/lib/format";
import { scoreFounderMatch } from "@/lib/matching";
import * as providers from "@/lib/providers";
import { OutreachSchema, type Founder, type Startup, type UserProfile } from "@/lib/schemas";
import {
  buildTestBanner,
  resetEtherealAccountCacheForTests,
  resetRateLimitForTests,
} from "@/lib/send-guard";
import nextConfig, { buildSecurityHeaders } from "@/next.config";

const baseUser: UserProfile = {
  id: "u_sec",
  name: "Dipam Barman",
  email: "dipam@example.com",
  city: "Bengaluru",
  education: [{ college: "IIT Madras", degree: "B.Tech", gradYear: 2025 }],
  skills: ["Python", "TypeScript"],
  interests: ["AI agents"],
  targetSectors: ["AI Infra / Foundation Models"],
  stagePreference: ["seed"],
  roles: [],
};

function jsonRequest(
  url: string,
  payload: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  const raw = JSON.stringify(payload);
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": "203.0.113.10",
      ...headers,
    },
    body: raw,
  });
}

describe("security and UX hardening", () => {
  beforeEach(() => {
    resetRateLimitForTests();
    resetEtherealAccountCacheForTests();
    delete process.env.APP_MODE;
  });

  it("sets strict CSP, X-Content-Type-Options, Referrer-Policy, and Permissions-Policy headers in next.config.ts", async () => {
    const headerRules = await nextConfig.headers!();
    expect(headerRules).toHaveLength(1);
    expect(headerRules[0].source).toBe("/(.*)");

    const prodHeaders = buildSecurityHeaders(false);
    const map = new Map(prodHeaders.map((h) => [h.key, h.value]));

    const csp = map.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("'unsafe-eval'");

    expect(map.get("X-Content-Type-Options")).toBe("nosniff");
    expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=()"
    );
  });

  it("enforces schema limits, Content-Length caps (413), and HTTP(S) previewUrl validation", async () => {
    // 1. CV text > 100,000 chars -> 400
    const tooLongCv = await parseCvPost(
      jsonRequest("http://localhost/api/parse-cv", {
        text: "a".repeat(100_005),
      })
    );
    expect(tooLongCv.status).toBe(400);

    // 2. Oversized Content-Length header on /api/parse-cv -> 413
    const hugeHeaderCv = await parseCvPost(
      jsonRequest(
        "http://localhost/api/parse-cv",
        { text: "hello" },
        { "content-length": "250000" }
      )
    );
    expect(hugeHeaderCv.status).toBe(413);

    // 3. Oversized subject (>200), body (>5000), founderId (>100), claimsMap (>50) -> 400
    const badSend = await sendTestEmailPost(
      jsonRequest("http://localhost/api/send-test-email", {
        user: baseUser,
        founderId: "f".repeat(101),
        to: "test@ethereal.email",
        subject: "s".repeat(201),
        body: "b".repeat(5001),
        claimsMap: Array.from({ length: 51 }, () => ({
          sentence: "Hi.",
          supportedBy: { kind: "profileField", field: "signoff", value: "Hi." },
        })),
      })
    );
    expect(badSend.status).toBe(400);

    // 4. Rejects javascript: XSS URL in OutreachSchema.previewUrl
    const xssOutreach = OutreachSchema.safeParse({
      id: "o1",
      founderId: "f_clueso_anand",
      subject: "Hello",
      body: "Hi Akash,",
      claimsMap: [],
      lastActionAt: new Date().toISOString(),
      previewUrl: "javascript:alert(1)",
    });
    expect(xssOutreach.success).toBe(false);
  });

  it("recomputes claims server-side on /api/send-test-email and blocks forged claimsMap", async () => {
    const res = await sendTestEmailPost(
      jsonRequest("http://localhost/api/send-test-email", {
        user: baseUser,
        founderId: "f_clueso_anand",
        to: "fake@ethereal.email",
        subject: "Reaching out",
        // Ungrounded claim ("worked at Stripe for 9 years") paired with forged clean claimsMap
        body: "Hi Akash,\n\nI led infrastructure at Stripe for 9 years.\n\nBest,\nDipam Barman",
        claimsMap: [
          {
            sentence: "I led infrastructure at Stripe for 9 years.",
            supportedBy: {
              kind: "profileField",
              field: "user.name",
              value: "Dipam Barman",
            },
          },
        ],
      })
    );

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error: string; claimsMap?: { supportedBy: unknown }[] };
    expect(data.error).toMatch(/Blocked send/i);
    expect(data.claimsMap?.some((c) => c.supportedBy === null)).toBe(true);
  });

  it("applies rate limiting to /api/parse-cv and /api/draft-email and ignores client provider in hosted mode", async () => {
    // Hosted mode ignores provider: "ollama"
    const cvRes = await parseCvPost(
      jsonRequest("http://localhost/api/parse-cv", {
        text: "Dipam Barman\ndipam@example.com\nPython, TypeScript",
        provider: "ollama",
      })
    );
    expect(cvRes.status).toBe(200);
    const cvJson = (await cvRes.json()) as {
      providerUsed: string;
      rawTextPreview?: string;
    };
    expect(cvJson.providerUsed).toBe("template");
    expect(cvJson.rawTextPreview).toBeUndefined();

    const draftRes = await draftEmailPost(
      jsonRequest("http://localhost/api/draft-email", {
        user: baseUser,
        founderId: "f_clueso_anand",
        provider: "ollama",
      })
    );
    expect(draftRes.status).toBe(200);
    const draftJson = (await draftRes.json()) as { providerUsed: string };
    expect(draftJson.providerUsed).toBe("template");

    // Exhaust parse-cv rate limit (30/hr/IP; 1 already sent above)
    for (let i = 0; i < 29; i++) {
      const ok = await parseCvPost(
        jsonRequest("http://localhost/api/parse-cv", {
          text: "Dipam Barman",
        })
      );
      expect(ok.status).toBe(200);
    }
    const limitedCv = await parseCvPost(
      jsonRequest("http://localhost/api/parse-cv", { text: "Dipam Barman" })
    );
    expect(limitedCv.status).toBe(429);
  });

  it("never includes founder email address in test-send banners", () => {
    const banner = buildTestBanner(
      {
        to: "sandbox@ethereal.email",
        subject: "Hi",
        body: "Body",
        intendedFounderName: "Akash Anand",
        intendedFounderEmail: "akash@clueso.io",
      },
      "HOSTED ETHEREAL TEST"
    );
    expect(banner).toContain("Akash Anand");
    expect(banner).not.toContain("akash@clueso.io");
  });

  it("normalizes new Indian startup sector chips cleanly in scoreFounderMatch", () => {
    const mkFounder = (id: string, sid: string): Founder => ({
      id,
      startupId: sid,
      name: "Test Founder",
      title: "CEO",
      titleIsFallback: false,
      college: null,
      pastCompanies: [],
      bio: null,
      linkedinUrl: null,
      twitterUrl: null,
      email: null,
      emailStatus: "unknown",
      emailConfidence: 0,
      emailEvidence: null,
      emailEvidenceItems: [],
      lastVerifiedAt: null,
      profileCompleteness: "complete",
      missingFields: [],
      sourceUrls: ["https://example.com/founder"],
    });

    const mkStartup = (id: string, sector: string): Startup => ({
      id,
      name: "TestCo",
      domain: "testco.example",
      oneLiner: "Building things",
      sector,
      stage: "seed",
      city: "Bengaluru",
      primaryCity: "Bengaluru",
      cities: ["Bengaluru"],
      foundedYear: 2025,
      fundingNote: null,
      techStack: [],
      hiringSignal: null,
      whyInteresting: null,
      sourceUrls: ["https://example.com/startup"],
    });

    const cases: [string, string][] = [
      ["Semiconductors", "Deeptech / Semiconductor AI"],
      ["Defence / Maritime AI", "Deeptech / Defence and maritime AI"],
      ["AI Infra / Foundation Models", "AI / Foundation models"],
      ["Consumer Hardware", "Consumer hardware / AI"],
      ["Robotics", "Robotics"],
      ["Deeptech", "Deeptech / Semiconductor AI"],
    ];

    for (const [userChip, startupSector] of cases) {
      const m = scoreFounderMatch(
        { ...baseUser, targetSectors: [userChip] },
        mkFounder("f1", "s1"),
        mkStartup("s1", startupSector)
      );
      expect(m.scoreBreakdown.sectorAndInterest).toBeGreaterThan(0);
    }
  });

  it("masks unexpected 500 errors and never leaks raw SMTP errors to the client", async () => {
    const spy = vi.spyOn(providers, "getMailer").mockReturnValue({
      mode: "hosted",
      getAllowedRecipient: async () => "sandbox@ethereal.email",
      sendTestMail: async () => {
        throw new Error("ECONNREFUSED smtp.internal.secret:2525");
      },
    });

    try {
      const res = await sendTestEmailPost(
        jsonRequest("http://localhost/api/send-test-email", {
          user: baseUser,
          founderId: "f_clueso_anand",
          to: "sandbox@ethereal.email",
          subject: "Python + AI -> Clueso",
          body: "Hi Akash,\n\nI build with Python.\n\nBest,\nDipam Barman",
        })
      );
      expect(res.status).toBe(500);
      const data = (await res.json()) as { error: string };
      expect(data.error).toBe(
        "Failed to deliver test email. Please try again later."
      );
      expect(data.error).not.toContain("ECONNREFUSED");
      expect(data.error).not.toContain("smtp.internal.secret");
    } finally {
      spy.mockRestore();
    }
  });

  it("GET /api/send-test-email returns { mode, recipientLocked: true } without provisioning Ethereal and enforces rate limit", async () => {
    const spy = vi.spyOn(providers, "getMailer");
    const req = new NextRequest("http://localhost/api/send-test-email", {
      method: "GET",
      headers: { "x-real-ip": "198.51.100.7" },
    });
    const res = await sendTestEmailGet(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ mode: "hosted", recipientLocked: true });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();

    for (let i = 0; i < 59; i++) {
      const ok = await sendTestEmailGet(req);
      expect(ok.status).toBe(200);
    }
    const throttled = await sendTestEmailGet(req);
    expect(throttled.status).toBe(429);
  });

  it("hosted POST /api/send-test-email ignores client `to` and succeeds across two different Ethereal accounts", async () => {
    let callCount = 0;
    const spy = vi.spyOn(providers, "getMailer").mockImplementation(() => {
      callCount++;
      const inbox = `sandbox-${callCount}@ethereal.email`;
      return {
        mode: "hosted",
        getAllowedRecipient: async () => inbox,
        sendTestMail: async (input) => ({
          messageId: `msg-${callCount}`,
          accepted: [inbox],
          deliveredTo: input.to,
          previewUrl: `https://ethereal.email/message/${callCount}`,
          mode: "hosted",
        }),
      };
    });

    try {
      const res1 = await sendTestEmailPost(
        jsonRequest("http://localhost/api/send-test-email", {
          user: baseUser,
          founderId: "f_clueso_anand",
          to: "wrong-recipient@evil.example",
          subject: "Python -> Clueso",
          body: "Hi Akash,\n\nI build with Python.\n\nBest,\nDipam Barman",
        })
      );
      expect(res1.status).toBe(200);
      const data1 = (await res1.json()) as { deliveredTo: string };
      expect(data1.deliveredTo).toBe("sandbox-1@ethereal.email");

      // Second POST handled by a different Ethereal instance/account still succeeds without `to`
      const res2 = await sendTestEmailPost(
        jsonRequest("http://localhost/api/send-test-email", {
          user: baseUser,
          founderId: "f_clueso_anand",
          subject: "TypeScript -> Clueso",
          body: "Hi Akash,\n\nI build with TypeScript.\n\nBest,\nDipam Barman",
        })
      );
      expect(res2.status).toBe(200);
      const data2 = (await res2.json()) as { deliveredTo: string };
      expect(data2.deliveredTo).toBe("sandbox-2@ethereal.email");
    } finally {
      spy.mockRestore();
    }
  });

  it("formats email evidence basis labels concisely for UI badges", () => {
    expect(
      formatEmailBasis({
        email: "akash@clueso.io",
        emailStatus: "verified",
        emailEvidenceItems: [
          {
            source: "aspmx.l.google.com",
            method: "smtpRcpt",
            detail: "250 OK",
            contribution: 0.4,
          },
        ],
      })
    ).toBe("Mailbox accepted by Google MX");

    expect(
      formatEmailBasis({
        email: "anuraag@shamrockus.ai",
        emailStatus: "verified",
        emailEvidenceItems: [
          {
            source: "https://shamrockus.ai",
            method: "publicPageDirect",
            detail: "Found on site",
            contribution: 0.4,
          },
        ],
      })
    ).toBe("Published on company site");

    expect(
      formatEmailBasis({
        email: "abhishek@soket.ai",
        emailStatus: "risky",
        emailEvidenceItems: [
          {
            source: "smtp.google.com",
            method: "smtpCatchAll",
            detail: "Catch-all",
            contribution: 0.1,
          },
        ],
      })
    ).toBe("Catch-all domain");

    expect(
      formatEmailBasis({
        email: "sarat@shamrockus.ai",
        emailStatus: "risky",
        emailEvidenceItems: [
          {
            source: "shamrockus-ai.mail.protection.outlook.com",
            method: "smtpPolicyBlocked",
            detail: "550 5.7.1",
            contribution: 0,
          },
        ],
      })
    ).toBe("Probe blocked");

    expect(
      formatEmailBasis({
        email: null,
        emailStatus: "unknown",
        emailEvidenceItems: [],
      })
    ).toBe("Domain unlisted");
  });
});
