"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  IncompleteProfileBadge,
  UnverifiedTitleBadge,
} from "@/components/FounderStatusBadges";
import {
  loadOptedOutFromDb,
  loadProfileFromDb,
  optOutFounderInDb,
  restoreOptedOutInDb,
} from "@/lib/db";
import {
  formatEmailBasis,
  formatFounderTitle,
  formatMissingFieldLabel,
  formatStartupCities,
  formatStartupStage,
} from "@/lib/format";
import { scoreFounderMatch } from "@/lib/matching";
import type { Founder, Startup, UserProfile } from "@/lib/schemas";

function EmailStatusBadge({
  status,
  confidence,
}: {
  status: Founder["emailStatus"];
  confidence: number;
}) {
  const pct = Math.round(confidence * 100);
  const styles =
    status === "verified"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-900"
      : status === "risky"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-900"
        : "border-slate-300/80 bg-slate-100/80 text-slate-600";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono-meta text-[11px] font-medium ${styles}`}
    >
      <span className="uppercase">{status}</span>
      <span className="opacity-75">• {pct}%</span>
    </span>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "F";
}

export function FounderProfileClient({
  founder,
  startup,
}: {
  founder: Founder;
  startup: Startup;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [optedOut, setOptedOut] = useState(false);

  useEffect(() => {
    void Promise.all([loadProfileFromDb(), loadOptedOutFromDb()])
      .then(([p, opted]) => {
        setProfile(p);
        setOptedOut(opted.includes(founder.id));
      })
      .catch(() => {
        setStorageError("Browser storage is unavailable in this session.");
      })
      .finally(() => {
        setLoaded(true);
      });
  }, [founder.id]);

  const match = useMemo(() => {
    if (!profile) return null;
    return scoreFounderMatch(profile, founder, startup);
  }, [profile, founder, startup]);

  async function handleOptOut() {
    await optOutFounderInDb(founder.id);
    setOptedOut(true);
  }

  async function handleRestore() {
    await restoreOptedOutInDb(founder.id);
    setOptedOut(false);
  }

  if (optedOut) {
    return (
      <div className="surface-card p-10 text-center">
        <p className="eyebrow text-rose-700">Compliance Opt-Out Applied</p>
        <h1 className="font-display mt-2 text-2xl font-medium text-slate-950">
          {founder.name} removed from outreach
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Any local outreach drafts or tracker entries for this founder have been
          deleted, and the profile is hidden from your Matches directory.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/matches"
            className="rounded-xl bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
          >
            Back to Matches
          </Link>
          <button
            type="button"
            onClick={() => void handleRestore()}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Undo Opt-Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-5 border-b border-slate-200/70 pb-6 sm:flex-row sm:items-end">
        <div className="flex items-start gap-4">
          <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0F3D2E] to-[#10B981] font-mono-meta text-base font-bold text-white shadow-md sm:flex">
            {getInitials(founder.name)}
          </div>
          <div>
            <Link
              href="/matches"
              className="font-mono-meta text-xs text-slate-500 hover:text-slate-900"
            >
              ← Back to Matches
            </Link>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-medium tracking-tight text-slate-950">
                {founder.name}
              </h1>
              <IncompleteProfileBadge founder={founder} />
            </div>
            <p className="mt-1 flex flex-wrap items-center text-sm text-slate-600">
              <span>{formatFounderTitle(founder)}</span>
              <UnverifiedTitleBadge show={founder.titleIsFallback} />
              <span className="mx-1">at</span>
              <span className="font-semibold text-slate-950">
                {startup.name}
              </span>{" "}
              <span className="ml-1 font-mono-meta text-xs text-slate-400">
                ({startup.domain || "domain unlisted"})
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleOptOut()}
            className="rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-600 backdrop-blur-md transition-colors hover:border-rose-300 hover:text-rose-700"
          >
            Opt-Out / Remove Record
          </button>
          <Link
            href={`/outreach/${founder.id}`}
            className="rounded-xl bg-gradient-to-r from-[#0F3D2E] to-[#14533F] px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:shadow-md"
          >
            Draft Personalised Email →
          </Link>
        </div>
      </div>

      {storageError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900"
        >
          {storageError}
        </div>
      )}

      {founder.profileCompleteness === "partial" && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-950 backdrop-blur-md">
          <span className="font-semibold">Incomplete profile:</span> Missing
          verified data for{" "}
          <span className="font-medium">
            {founder.missingFields.map(formatMissingFieldLabel).join(", ") ||
              "optional fields"}
          </span>
          . Matching skips these features, and outreach emails will never invent
          or quote missing facts.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column */}
        <div className="space-y-6 lg:col-span-7">
          <section className="surface-card p-6">
            <h2 className="text-base font-semibold text-slate-950">
              Founder Background
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {founder.bio || "No bio stored."}
            </p>

            <dl className="mt-5 grid gap-4 border-t border-slate-200/70 pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="eyebrow text-slate-400">Education</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {founder.college || "Not listed"}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-slate-400">Past Companies</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {founder.pastCompanies.length > 0
                    ? founder.pastCompanies.join(", ")
                    : "Not listed"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="eyebrow text-slate-400">
                  Public Profiles (outbound link only — never scraped)
                </dt>
                <dd className="mt-2 flex flex-wrap gap-3 text-xs">
                  {founder.linkedinUrl && (
                    <a
                      href={founder.linkedinUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 font-medium text-emerald-900 hover:border-emerald-600"
                    >
                      LinkedIn Profile ↗
                    </a>
                  )}
                  {founder.twitterUrl && (
                    <a
                      href={founder.twitterUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 font-medium text-emerald-900 hover:border-emerald-600"
                    >
                      X / Twitter ↗
                    </a>
                  )}
                  {!founder.linkedinUrl && !founder.twitterUrl && (
                    <span className="text-slate-400">None listed</span>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className="surface-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-950">
                Company Overview — {startup.name}
              </h2>
              <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-0.5 font-mono-meta text-[11px] text-slate-600">
                {startup.sector} • {formatStartupStage(startup.stage)}
              </span>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-900">
              {startup.oneLiner}
            </p>

            <dl className="mt-5 grid gap-4 border-t border-slate-200/70 pt-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="eyebrow text-slate-400">
                  {startup.cities && startup.cities.length > 1
                    ? "Cities"
                    : "City"}
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {formatStartupCities(startup)}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-slate-400">Founded</dt>
                <dd className="mt-1 font-mono-meta text-sm font-medium text-slate-900">
                  {startup.foundedYear ?? "Not listed"}
                </dd>
              </div>
              <div>
                <dt className="eyebrow text-slate-400">Stage</dt>
                <dd className="mt-1 font-mono-meta text-sm font-medium text-slate-900">
                  {formatStartupStage(startup.stage)}
                </dd>
              </div>
            </dl>

            {startup.techStack.length > 0 && (
              <div className="mt-5 border-t border-slate-200/70 pt-4">
                <p className="eyebrow text-slate-400">Tech Stack</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {startup.techStack.map((tech) => (
                    <span
                      key={tech}
                      className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-0.5 font-mono-meta text-xs text-slate-800"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 space-y-2.5 border-t border-slate-200/70 pt-4 text-xs leading-relaxed text-slate-600">
              {startup.hiringSignal && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-emerald-950">
                  <span className="font-semibold">Hiring signal: </span>
                  {startup.hiringSignal}
                </div>
              )}
              {startup.whyInteresting && (
                <p>
                  <span className="font-semibold text-slate-900">
                    Why interesting:{" "}
                  </span>
                  {startup.whyInteresting}
                </p>
              )}
              {startup.fundingNote && (
                <p>
                  <span className="font-semibold text-slate-900">
                    Funding note:{" "}
                  </span>
                  {startup.fundingNote}
                </p>
              )}
            </div>
          </section>

          <section className="surface-card p-6">
            <h2 className="text-base font-semibold text-slate-950">
              Verified Source Registry
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Every startup and founder record requires at least one public
              source URL.
            </p>
            <ul className="mt-3 divide-y divide-slate-200/60 text-xs">
              {founder.sourceUrls.map((url) => (
                <li key={`f-${url}`} className="flex items-center gap-2.5 py-2.5">
                  <span className="eyebrow rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                    Founder
                  </span>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 truncate text-emerald-900 underline underline-offset-2"
                  >
                    {url} ↗
                  </a>
                </li>
              ))}
              {startup.sourceUrls.map((url) => (
                <li key={`s-${url}`} className="flex items-center gap-2.5 py-2.5">
                  <span className="eyebrow rounded bg-slate-100 px-2 py-0.5 text-slate-600">
                    Startup
                  </span>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 truncate text-emerald-900 underline underline-offset-2"
                  >
                    {url} ↗
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Right column */}
        <aside className="space-y-6 lg:col-span-5">
          <section className="surface-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-950">
                Email Verification
              </h2>
              <EmailStatusBadge
                status={founder.emailStatus}
                confidence={founder.emailConfidence}
              />
            </div>

            <div className="mt-4 rounded-xl border border-slate-200/80 bg-white/75 p-4">
              <div className="eyebrow text-slate-400">
                {founder.emailStatus === "verified"
                  ? "Verified Business Address"
                  : founder.emailStatus === "risky"
                    ? "Candidate Address (Unverified — Catch-all / Policy-Blocked)"
                    : "Business Address"}
              </div>
              <div className="mt-1 font-mono-meta text-sm font-semibold text-slate-950">
                {founder.email || "No verified address stored"}
              </div>
              <div className="mt-2 font-mono-meta text-[11px] text-emerald-900">
                Basis: {formatEmailBasis(founder)}
              </div>
              <p className="mt-2 text-[11px] leading-snug text-slate-500">
                Public business contact data kept for evaluation only; use Opt-Out / Remove Record above to exclude this profile.
              </p>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                <span>Confidence Score</span>
                <span className="font-mono-meta font-semibold text-slate-950">
                  {founder.emailConfidence.toFixed(2)} / 1.00
                </span>
              </div>
              {founder.lastVerifiedAt && (
                <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
                  <span>Last verified</span>
                  <span className="font-mono-meta text-slate-900">
                    {new Date(founder.lastVerifiedAt).toLocaleDateString()}
                  </span>
                </div>
              )}
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    founder.emailStatus === "verified"
                      ? "bg-gradient-to-r from-[#0F3D2E] to-[#10B981]"
                      : founder.emailStatus === "risky"
                        ? "bg-amber-500"
                        : "bg-slate-400"
                  }`}
                  style={{ width: `${Math.round(founder.emailConfidence * 100)}%` }}
                />
              </div>
            </div>

            {founder.emailEvidenceItems.length > 0 ? (
              <div className="mt-4">
                <p className="eyebrow text-slate-500">Evidence Audit</p>
                <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/70">
                  <table className="w-full min-w-[320px] text-left text-xs">
                    <thead className="bg-slate-50/90 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Method</th>
                        <th className="px-3 py-2 font-medium">Detail</th>
                        <th className="px-3 py-2 text-right font-medium">Wt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60">
                      {founder.emailEvidenceItems.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono-meta text-[11px] whitespace-nowrap text-slate-900">
                            {item.method}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            <div className="break-words">{item.detail}</div>
                            <div className="mt-0.5 max-w-[180px] truncate font-mono-meta text-[10px] text-slate-400 sm:max-w-xs">
                              {item.source}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono-meta font-semibold text-emerald-800">
                            {item.contribution >= 0
                              ? `+${item.contribution.toFixed(2)}`
                              : item.contribution.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              founder.emailEvidence && (
                <p className="mt-3 text-xs text-slate-600">
                  Evidence: {founder.emailEvidence}
                </p>
              )
            )}
          </section>

          <section className="surface-card p-6">
            <h2 className="text-base font-semibold text-slate-950">
              Verified Overlaps With You
            </h2>
            {!loaded ? (
              <div className="mt-3 h-20 animate-pulse rounded-xl bg-slate-100" />
            ) : !match ? (
              <p className="mt-2 text-xs text-slate-600">
                Save your background first to compute exact overlap facts.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="flex items-baseline justify-between rounded-xl border border-slate-200/80 bg-white/75 px-4 py-3">
                  <span className="eyebrow text-slate-500">Match Score</span>
                  <span className="font-mono-meta text-2xl font-bold tabular-nums text-slate-950">
                    {match.score} / 100
                  </span>
                </div>

                {match.overlapFacts.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    No direct overlap facts found with your current profile.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {match.overlapFacts.map((fact, idx) => (
                      <li
                        key={`${fact.type}-${idx}`}
                        className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs"
                      >
                        <div className="eyebrow text-emerald-900">
                          {fact.type}
                        </div>
                        <div className="mt-1 text-slate-900">
                          <span className="font-medium">You:</span>{" "}
                          {fact.userValue}
                        </div>
                        <div className="text-slate-900">
                          <span className="font-medium">
                            Founder / Startup:
                          </span>{" "}
                          {fact.founderValue}
                        </div>
                        <a
                          href={fact.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-block font-mono-meta text-[11px] text-emerald-900 underline underline-offset-2"
                        >
                          Source ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
