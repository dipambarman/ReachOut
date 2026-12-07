"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  IncompleteProfileBadge,
  UnverifiedTitleBadge,
} from "@/components/FounderStatusBadges";
import { stripUnsupportedSentences } from "@/lib/claims-check";
import {
  getOutreachForFounderFromDb,
  loadProfileFromDb,
  upsertOutreachInDb,
} from "@/lib/db";
import { formatMissingFieldLabel } from "@/lib/format";
import type { EmailTone } from "@/lib/llm/provider";
import type { AppMode } from "@/lib/providers";
import type { ClaimEntry, Founder, Startup, UserProfile } from "@/lib/schemas";

export function OutreachReviewClient({
  founder,
  startup,
  appMode,
}: {
  founder: Founder;
  startup: Startup;
  appMode: AppMode;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [tone, setTone] = useState<EmailTone>("concise");
  const [providerMode, setProviderMode] = useState<"ollama" | "template">(
    appMode === "full" ? "ollama" : "template"
  );
  const [subjects, setSubjects] = useState<[string, string]>(["", ""]);
  const [selectedSubjectIdx, setSelectedSubjectIdx] = useState<0 | 1>(0);
  const [customSubject, setCustomSubject] = useState("");
  const [body, setBody] = useState("");
  const [claimsMap, setClaimsMap] = useState<ClaimEntry[]>([]);
  const [providerUsed, setProviderUsed] = useState<string>(
    appMode === "full" ? "ollama" : "template"
  );
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);

  const [isDrafting, setIsDrafting] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const [testRecipient, setTestRecipient] = useState("");
  const [lastPreviewUrl, setLastPreviewUrl] = useState<string | null>(null);
  const [testEnvStatus, setTestEnvStatus] = useState<{
    mode: AppMode;
    testEmailConfigured: boolean;
    testEmailTo: string | null;
    smtpHost: string;
    smtpPort: number;
  } | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recheckAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/send-test-email")
      .then((r) => r.json())
      .then((data) => {
        setTestEnvStatus(data);
        if (data.testEmailTo) setTestRecipient(data.testEmailTo);
      })
      .catch(() => {});

    void Promise.all([
      loadProfileFromDb(),
      getOutreachForFounderFromDb(founder.id),
    ]).then(([savedProfile, existingOutreach]) => {
      setProfile(savedProfile);
      setLoaded(true);

      if (existingOutreach && savedProfile) {
        setCustomSubject(existingOutreach.subject);
        setSubjects([existingOutreach.subject, existingOutreach.subject]);
        setBody(existingOutreach.body);
        setClaimsMap(existingOutreach.claimsMap);
        setLastPreviewUrl(existingOutreach.previewUrl ?? null);
      } else if (savedProfile) {
        void generateDraft(
          savedProfile,
          "concise",
          appMode === "full" ? "ollama" : "template"
        );
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [founder.id, appMode]);

  async function generateDraft(
    user: UserProfile,
    nextTone: EmailTone,
    nextProvider: "ollama" | "template"
  ) {
    setIsDrafting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/draft-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user,
          founderId: founder.id,
          tone: nextTone,
          provider: nextProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate draft");

      setSubjects(data.subjects);
      setSelectedSubjectIdx(0);
      setCustomSubject(data.subjects[0]);
      setBody(data.body);
      setClaimsMap(data.claimsMap);
      setProviderUsed(data.providerUsed);
      setFallbackReason(data.fallbackReason ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Drafting failed");
    } finally {
      setIsDrafting(false);
    }
  }

  async function recheckClaims(nextBody: string) {
    if (!profile) return;
    if (recheckAbortRef.current) {
      recheckAbortRef.current.abort();
    }
    const controller = new AbortController();
    recheckAbortRef.current = controller;
    setIsChecking(true);
    try {
      const res = await fetch("/api/draft-email", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user: profile,
          founderId: founder.id,
          customBody: nextBody,
        }),
      });
      const data = await res.json();
      if (!controller.signal.aborted && res.ok && Array.isArray(data.claimsMap)) {
        setClaimsMap(data.claimsMap);
      }
    } catch {
      // Aborted or transient network error during live typing
    } finally {
      if (!controller.signal.aborted) {
        setIsChecking(false);
      }
    }
  }

  function handleBodyChange(nextBody: string) {
    setBody(nextBody);
    if (recheckTimerRef.current) {
      clearTimeout(recheckTimerRef.current);
    }
    recheckTimerRef.current = setTimeout(() => {
      void recheckClaims(nextBody);
    }, 250);
  }

  function handleRemoveUnsupported() {
    const cleaned = stripUnsupportedSentences(claimsMap);
    setBody(cleaned);
    void recheckClaims(cleaned);
    setNotice("Removed unsupported sentences from draft.");
  }

  async function handleSaveDraft() {
    const existing = await getOutreachForFounderFromDb(founder.id);
    const now = new Date().toISOString();
    await upsertOutreachInDb({
      id: `outreach-${founder.id}`,
      founderId: founder.id,
      subject:
        customSubject ||
        subjects[selectedSubjectIdx] ||
        `Reaching out to ${startup.name}`,
      body,
      claimsMap,
      status: "drafted",
      lastActionAt: now,
      followUpAt: existing?.followUpAt ?? null,
      previewUrl: existing?.previewUrl ?? null,
      notes: `Draft saved (${tone} tone, ${providerUsed}).`,
    });
    setNotice("Draft saved to Outreach Tracker.");
  }

  async function handleTestSend() {
    setError(null);
    setNotice(null);

    if (claimsMap.some((c) => c.supportedBy === null)) {
      setError(
        "Blocked: remove or correct all unsupported claims in the Claims Check panel before test-sending."
      );
      return;
    }

    setIsSending(true);
    try {
      const finalSubject =
        customSubject ||
        subjects[selectedSubjectIdx] ||
        `Reaching out to ${startup.name}`;
      const res = await fetch("/api/send-test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user: profile,
          founderId: founder.id,
          to: testRecipient,
          subject: finalSubject,
          body,
          claimsMap,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.claimsMap)) {
        setClaimsMap(data.claimsMap);
      }
      if (!res.ok) throw new Error(data.error || "Test send failed");

      const defaultFollowUp = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

      const previewUrl: string | null = data.previewUrl ?? null;
      setLastPreviewUrl(previewUrl);

      await upsertOutreachInDb({
        id: `outreach-${founder.id}`,
        founderId: founder.id,
        subject: finalSubject,
        body,
        claimsMap,
        status: "testSent",
        lastActionAt: new Date().toISOString(),
        followUpAt: defaultFollowUp,
        previewUrl,
        notes: previewUrl
          ? `Sent to Ethereal inbox (${data.deliveredTo}).`
          : `Test-sent to ${data.deliveredTo} (messageId: ${data.messageId}).`,
      });
      setNotice(
        previewUrl
          ? `Test email delivered to Ethereal inbox (${data.deliveredTo}).`
          : `Test email sent to ${data.deliveredTo} and logged in Tracker.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test send failed");
    } finally {
      setIsSending(false);
    }
  }

  const wordCount = body.trim().split(/\s+/).filter(Boolean).length;
  const unsupportedCount = claimsMap.filter((c) => c.supportedBy === null).length;
  const verifiedCount = claimsMap.length - unsupportedCount;

  if (!loaded) {
    return (
      <div className="surface-card space-y-3 p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-44 w-full animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="surface-card p-10 text-center">
        <h1 className="font-display text-2xl font-medium text-slate-950">
          Candidate profile required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Add your background first so drafts are grounded strictly in verified
          overlaps.
        </p>
        <Link
          href="/"
          className="mt-5 inline-block rounded-xl bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
        >
          Go to Profile
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/70 pb-6">
        <div>
          <Link
            href={`/founders/${founder.id}`}
            className="font-mono-meta text-xs text-slate-500 hover:text-slate-900"
          >
            ← Back to {founder.name}
          </Link>
          <p className="eyebrow mt-3 text-emerald-800">
            Step 04 • Compose Studio
          </p>
          <h1 className="font-display mt-1.5 text-3xl font-medium tracking-tight text-slate-950">
            Outreach to {founder.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono-meta text-xs text-slate-500">
            <span>{startup.name}</span>
            <span>•</span>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-900">
              {providerUsed === "ollama"
                ? "AI-Assisted • Claims-Checked"
                : "Claims-Checked Draft"}
            </span>
            <IncompleteProfileBadge founder={founder} />
            <UnverifiedTitleBadge show={founder.titleIsFallback} />
            {fallbackReason && appMode === "full" && (
              <span className="text-amber-700">({fallbackReason})</span>
            )}
          </div>
          {founder.profileCompleteness === "partial" &&
            founder.missingFields.length > 0 && (
              <p className="mt-2 text-xs text-amber-900">
                Missing fields excluded from claims:{" "}
                {founder.missingFields.map(formatMissingFieldLabel).join(", ")}.
              </p>
            )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {appMode === "full" && (
            <div className="flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5 text-xs">
              {(["ollama", "template"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={isDrafting}
                  onClick={() => {
                    setProviderMode(mode);
                    void generateDraft(profile, tone, mode);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    providerMode === mode
                      ? "bg-[#0F3D2E] text-white"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  {mode === "ollama" ? "Ollama" : "Template"}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/80 p-1 text-xs shadow-2xs backdrop-blur-md">
            {(["concise", "warm", "direct"] as EmailTone[]).map((t) => (
              <button
                key={t}
                type="button"
                disabled={isDrafting}
                onClick={() => {
                  setTone(t);
                  void generateDraft(profile, t, providerMode);
                }}
                className={`rounded-lg px-3 py-1 font-medium capitalize transition-colors ${
                  tone === t
                    ? "bg-[#0F3D2E] text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-950 backdrop-blur-md">
          {notice}{" "}
          {lastPreviewUrl && (
            <>
              <a
                href={lastPreviewUrl}
                target="_blank"
                rel="noreferrer"
                className="ml-1 font-semibold underline"
              >
                Open Test Preview (Public URL) ↗
              </a>
              <span className="ml-1.5 text-xs text-emerald-900">
                (Note: Ethereal preview links are public to anyone with the URL.)
              </span>
            </>
          )}{" "}
          <Link href="/tracker" className="ml-2 font-semibold underline">
            Open Tracker →
          </Link>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-900 backdrop-blur-md">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Email Studio & Test Send */}
        <div className="space-y-6 lg:col-span-7">
          <section className="surface-card space-y-5 p-6">
            <div>
              <label className="eyebrow block text-slate-500">
                Subject Line Options
              </label>
              <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                {subjects.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setSelectedSubjectIdx(idx as 0 | 1);
                      setCustomSubject(opt);
                    }}
                    className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-all duration-150 ${
                      selectedSubjectIdx === idx && customSubject === opt
                        ? "border-[#0F3D2E] bg-[#0F3D2E] text-white shadow-sm"
                        : "border-slate-200/80 bg-white/70 text-slate-900 hover:bg-white"
                    }`}
                  >
                    <span className="eyebrow block text-[10px] opacity-75">
                      Angle 0{idx + 1}
                    </span>
                    <span className="mt-0.5 block font-medium">
                      {opt || "—"}
                    </span>
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Subject line"
                className="mt-2.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="eyebrow text-slate-500">Email Body</label>
                <span
                  className={`font-mono-meta text-xs font-medium ${
                    wordCount > 120 ? "text-rose-700" : "text-emerald-800"
                  }`}
                >
                  {wordCount} / 120 words
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    wordCount > 120
                      ? "bg-rose-600"
                      : "bg-gradient-to-r from-[#0F3D2E] to-[#10B981]"
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((wordCount / 120) * 100))}%`,
                  }}
                />
              </div>
              <textarea
                rows={9}
                value={body}
                onChange={(e) => handleBodyChange(e.target.value)}
                className="mt-2.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-4 py-3 text-sm leading-relaxed text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void generateDraft(profile, tone, providerMode)}
                  disabled={isDrafting}
                  className="rounded-xl border border-slate-200 bg-white/85 px-3.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-white"
                >
                  {isDrafting ? "Drafting..." : "Regenerate"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveDraft()}
                  className="rounded-xl border border-slate-200 bg-white/85 px-3.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-white"
                >
                  Save to Tracker
                </button>
              </div>
            </div>
          </section>

          <section className="surface-card p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-950">
                Safe Test Delivery
              </h2>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono-meta text-[10px] font-semibold text-emerald-900">
                SANDBOX LOCKED
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {appMode === "hosted"
                ? "Recipient is locked to a disposable Ethereal preview inbox so founders are never emailed. Note: Ethereal preview links are public to anyone with the URL—avoid putting sensitive personal data in test sends."
                : "Recipient is locked to your configured local test inbox (Mailpit) so real founders are never contacted."}
            </p>

            {testEnvStatus && !testEnvStatus.testEmailConfigured && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900">
                {appMode === "hosted"
                  ? "Ethereal test account will be initialized automatically on send."
                  : "Set TEST_RECIPIENT in .env to enable test sending in full mode."}
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder={
                  appMode === "hosted"
                    ? "Locked to Ethereal test inbox"
                    : "Must match TEST_RECIPIENT"
                }
                className="flex-1 rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleTestSend()}
                disabled={isSending || unsupportedCount > 0 || !body.trim()}
                className="rounded-xl bg-gradient-to-r from-[#0F3D2E] to-[#14533F] px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:shadow-md disabled:opacity-45"
              >
                {isSending ? "Sending..." : "Send Test Email"}
              </button>
            </div>
          </section>
        </div>

        {/* Right: Claims Verification Ledger */}
        <aside className="lg:col-span-5">
          <section className="surface-card p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-950">
                  Claims Check Ledger
                </h2>
                <p className="text-xs text-slate-500">
                  Every sentence mapped to stored overlap or profile evidence.
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono-meta text-[11px] font-semibold ${
                  unsupportedCount === 0
                    ? "bg-emerald-500/10 text-emerald-900"
                    : "bg-rose-500/10 text-rose-800"
                }`}
              >
                {isChecking
                  ? "Checking..."
                  : `${verifiedCount}/${claimsMap.length} verified`}
              </span>
            </div>

            {unsupportedCount > 0 && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-900">
                <span>
                  {unsupportedCount} unsupported claim(s) flagged. Sending is
                  blocked.
                </span>
                <button
                  type="button"
                  onClick={handleRemoveUnsupported}
                  className="shrink-0 rounded-lg bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-800"
                >
                  Strip Flagged
                </button>
              </div>
            )}

            <ul className="mt-4 space-y-2.5">
              {claimsMap.map((entry, idx) => {
                const supported = entry.supportedBy !== null;
                return (
                  <li
                    key={idx}
                    className={`rounded-xl border p-3.5 text-xs transition-colors ${
                      supported
                        ? "border-emerald-500/20 bg-emerald-500/10"
                        : "border-rose-500/30 bg-rose-500/10"
                    }`}
                  >
                    <p className="font-medium leading-snug text-slate-950">
                      {entry.sentence}
                    </p>
                    {entry.supportedBy === null ? (
                      <p className="mt-1.5 font-mono-meta text-[11px] font-semibold text-rose-800">
                        UNSUPPORTED • Edit or strip before sending
                      </p>
                    ) : "kind" in entry.supportedBy ? (
                      <p className="mt-1.5 font-mono-meta text-[11px] text-emerald-900">
                        Verified field: {entry.supportedBy.field} (
                        {entry.supportedBy.value})
                      </p>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-emerald-900">
                        <span className="font-mono-meta font-semibold uppercase">
                          [{entry.supportedBy.type}]
                        </span>{" "}
                        {entry.supportedBy.userValue} ↔{" "}
                        {entry.supportedBy.founderValue}{" "}
                        <a
                          href={entry.supportedBy.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono-meta underline"
                        >
                          Source ↗
                        </a>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
