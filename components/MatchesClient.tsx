"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  IncompleteProfileBadge,
  UnverifiedTitleBadge,
} from "@/components/FounderStatusBadges";
import { MATCH_WEIGHTS } from "@/config/weights";
import {
  loadOptedOutFromDb,
  loadProfileFromDb,
  restoreOptedOutInDb,
  saveProfileToDb,
} from "@/lib/db";
import {
  formatEmailBasis,
  formatFounderTitle,
  formatMissingFieldLabel,
  formatStartupCities,
  formatStartupStage,
} from "@/lib/format";
import { rankFoundersForUser } from "@/lib/matching";
import type { Founder, Startup, UserProfile } from "@/lib/schemas";
import { createSampleProfile } from "@/lib/storage";

const FEATURE_META: { key: keyof typeof MATCH_WEIGHTS; label: string }[] = [
  { key: "college", label: "College / Tier" },
  { key: "pastCompany", label: "Past Company" },
  { key: "skills", label: "Tech Stack" },
  { key: "sectorAndInterest", label: "Sector & Interest" },
  { key: "city", label: "City" },
  { key: "stage", label: "Stage" },
];

function EmailConfidenceBadge({
  status,
  confidence,
  basis,
}: {
  status: Founder["emailStatus"];
  confidence: number;
  basis: string;
}) {
  const pct = Math.round(confidence * 100);
  const styles =
    status === "verified"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-900"
      : status === "risky"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-900"
        : "border-slate-300/70 bg-slate-100/80 text-slate-600";

  return (
    <div className="space-y-1">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-meta text-[11px] font-medium ${styles}`}
      >
        <span className="uppercase">{status}</span>
        <span className="opacity-75">{pct}%</span>
      </span>
      <div className="font-mono-meta text-[10px] leading-tight text-slate-500">
        {basis}
      </div>
    </div>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "F";
}

export function MatchesClient({
  startups,
  founders,
}: {
  startups: Startup[];
  founders: Founder[];
  isSampleData: boolean;
  defaultRankerAvailable: boolean;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [optedOutIds, setOptedOutIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [sectorFilter, setSectorFilter] = useState("all");
  const [emailFilter, setEmailFilter] = useState<
    "all" | "verified" | "risky" | "unknown"
  >("all");
  const [openScoreId, setOpenScoreId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    void Promise.all([loadProfileFromDb(), loadOptedOutFromDb()])
      .then(([p, opted]) => {
        setProfile(p);
        setOptedOutIds(opted);
      })
      .catch(() => {
        setStorageError("Browser storage is unavailable in this session.");
      })
      .finally(() => {
        setLoaded(true);
      });
  }, []);

  const sectors = useMemo(
    () => Array.from(new Set(startups.map((s) => s.sector))),
    [startups]
  );

  const visibleFounders = useMemo(
    () => founders.filter((f) => !optedOutIds.includes(f.id)),
    [founders, optedOutIds]
  );

  const allRanked = useMemo(() => {
    if (!profile) return [];
    return rankFoundersForUser(profile, visibleFounders, startups);
  }, [profile, visibleFounders, startups]);

  const ranked = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRanked.filter(({ founder, startup }) => {
      if (sectorFilter !== "all" && startup.sector !== sectorFilter) return false;
      if (emailFilter !== "all" && founder.emailStatus !== emailFilter) {
        return false;
      }
      if (q) {
        const hay = [
          founder.name,
          startup.name,
          startup.sector,
          formatStartupCities(startup),
          ...startup.techStack,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRanked, sectorFilter, emailFilter, searchQuery]);

  const kpis = useMemo(() => {
    const verifiedCount = visibleFounders.filter(
      (f) => f.emailStatus === "verified"
    ).length;
    const topScore = allRanked[0]?.match.score ?? 0;
    const avgScore =
      allRanked.length > 0
        ? Math.round(
            allRanked.reduce((sum, item) => sum + item.match.score, 0) /
              allRanked.length
          )
        : 0;
    return {
      total: visibleFounders.length,
      verifiedCount,
      topScore,
      avgScore,
    };
  }, [visibleFounders, allRanked]);

  if (!loaded) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="surface-card h-20 animate-pulse" />
          ))}
        </div>
        <div className="surface-card h-64 animate-pulse" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="surface-card p-12 text-center">
        <p className="eyebrow text-slate-500">Match Registry</p>
        <h1 className="font-display mt-2 text-3xl font-medium text-slate-950">
          Add your background to unlock matches
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Save your CV or autofill a quick profile to inspect explainable scores
          and verified founder overlaps.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#14533F]"
          >
            Go to Profile &amp; Upload CV →
          </Link>
          <button
            type="button"
            onClick={() => {
              const demo = createSampleProfile();
              void saveProfileToDb(demo).then(() => setProfile(demo));
            }}
            className="rounded-xl border border-slate-200 bg-white/80 px-5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-white"
          >
            Try Sample Profile
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/70 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow text-emerald-800">Step 02 • Match Registry</p>
          <h1 className="font-display mt-2 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
            Ranked Founders for {profile.name}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Weighted scoring across college, past companies, tech stack, sector,
            city, and stage.
          </p>
        </div>
        <Link
          href="/"
          className="self-start rounded-xl border border-white/90 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:bg-white hover:text-slate-950"
        >
          Edit Profile
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="surface-card px-5 py-4">
          <p className="eyebrow text-slate-500">Founders Ranked</p>
          <p className="font-mono-meta mt-1 text-2xl font-bold text-slate-950">
            {kpis.total}
          </p>
        </div>
        <div className="surface-card px-5 py-4">
          <p className="eyebrow text-slate-500">Verified Emails</p>
          <p className="font-mono-meta mt-1 text-2xl font-bold text-emerald-800">
            {kpis.verifiedCount}
          </p>
        </div>
        <div className="surface-card px-5 py-4">
          <p className="eyebrow text-slate-500">Top Match Score</p>
          <p className="font-mono-meta mt-1 text-2xl font-bold text-slate-950">
            {kpis.topScore}
            <span className="text-xs font-normal text-slate-400"> / 100</span>
          </p>
        </div>
        <div className="surface-card px-5 py-4">
          <p className="eyebrow text-slate-500">Average Score</p>
          <p className="font-mono-meta mt-1 text-2xl font-bold text-slate-600">
            {kpis.avgScore}
            <span className="text-xs font-normal text-slate-400"> / 100</span>
          </p>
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

      {/* Search & Filter Toolbar */}
      <div className="surface-card flex flex-col justify-between gap-3 p-4 md:flex-row md:items-center">
        <label htmlFor="matches-search-input" className="sr-only">
          Search founders, startups, cities, or stack
        </label>
        <input
          id="matches-search-input"
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search founder, startup, city, or tech stack..."
          className="w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none md:max-w-xs"
        />

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-0.5 text-xs">
            {(["all", "verified", "risky", "unknown"] as const).map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={emailFilter === status}
                onClick={() => setEmailFilter(status)}
                className={`rounded-lg px-3 py-1 font-medium capitalize transition-all ${
                  emailFilter === status
                    ? "bg-[#0F3D2E] text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                {status === "all" ? "All Emails" : status}
              </button>
            ))}
          </div>

          <label htmlFor="matches-sector-select" className="sr-only">
            Filter by sector
          </label>
          <select
            id="matches-sector-select"
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-700 focus:outline-none sm:w-auto"
          >
            <option value="all">All Sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {optedOutIds.length > 0 && (
        <div className="surface-subtle flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-slate-600">
          <span>
            {optedOutIds.length} founder record(s) hidden via compliance
            opt-out.
          </span>
          <button
            type="button"
            onClick={() => {
              void Promise.all(
                optedOutIds.map((id) => restoreOptedOutInDb(id))
              ).then(() => setOptedOutIds([]));
            }}
            className="font-semibold text-emerald-800 hover:underline"
          >
            Restore hidden records
          </button>
        </div>
      )}

      {ranked.length === 0 ? (
        <div className="surface-card p-10 text-center text-sm text-slate-500">
          No founders match your current search or filter criteria.
        </div>
      ) : (
        <div className="surface-card overflow-visible">
          <div className="hidden border-b border-slate-200/70 bg-white/40 px-5 py-3 md:grid md:grid-cols-12 md:gap-4">
            <div className="eyebrow col-span-4 text-slate-500">
              Founder &amp; Startup
            </div>
            <div className="eyebrow col-span-4 text-slate-500">
              Explainable Overlap
            </div>
            <div className="eyebrow col-span-2 text-slate-500">
              Email Confidence
            </div>
            <div className="eyebrow col-span-2 text-right text-slate-500">
              Score / Action
            </div>
          </div>

          <div className="divide-y divide-slate-200/60">
            {ranked.map(({ match, founder, startup }) => (
              <div
                key={founder.id}
                className="grid gap-4 px-5 py-4 transition-colors duration-150 hover:bg-white/60 md:grid-cols-12 md:items-center"
              >
                <div className="flex items-start gap-3 md:col-span-4">
                  <div className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F3D2E]/15 to-emerald-500/20 font-mono-meta text-xs font-bold text-[#0F3D2E] sm:flex">
                    {getInitials(founder.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/founders/${founder.id}`}
                        className="text-base font-semibold text-slate-950 hover:text-emerald-800 hover:underline"
                      >
                        {founder.name}
                      </Link>
                      <IncompleteProfileBadge founder={founder} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center text-xs text-slate-600">
                      <span>{formatFounderTitle(founder)}</span>
                      <UnverifiedTitleBadge show={founder.titleIsFallback} />
                      <span className="mx-1">•</span>
                      <span className="font-semibold text-slate-900">
                        {startup.name}
                      </span>
                    </div>
                    <div className="mt-1 font-mono-meta text-[11px] text-slate-400">
                      {startup.sector} • {formatStartupStage(startup.stage)} •{" "}
                      {formatStartupCities(startup)}
                    </div>
                    {founder.profileCompleteness === "partial" &&
                      founder.missingFields.length > 0 && (
                        <div className="mt-1 font-mono-meta text-[10px] text-amber-800">
                          Missing:{" "}
                          {founder.missingFields
                            .slice(0, 3)
                            .map(formatMissingFieldLabel)
                            .join(", ")}
                          {founder.missingFields.length > 3
                            ? ` +${founder.missingFields.length - 3} more`
                            : ""}
                        </div>
                      )}
                  </div>
                </div>

                <div className="md:col-span-4">
                  <p className="text-[13px] leading-snug text-slate-800">
                    {match.reasons[0]}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {FEATURE_META.filter(
                      (f) => (match.scoreBreakdown[f.key] ?? 0) > 0
                    ).map((f) => (
                      <span
                        key={f.key}
                        className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 font-mono-meta text-[10px] font-medium text-emerald-900"
                      >
                        {f.label} +{match.scoreBreakdown[f.key]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-2">
                  <EmailConfidenceBadge
                    status={founder.emailStatus}
                    confidence={founder.emailConfidence}
                    basis={formatEmailBasis(founder)}
                  />
                  <div className="mt-1 font-mono-meta text-[11px] text-slate-400">
                    {match.overlapFacts.length} verified overlap(s)
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 md:col-span-2 md:justify-end">
                  <div className="group relative">
                    <button
                      type="button"
                      tabIndex={0}
                      aria-expanded={openScoreId === founder.id}
                      aria-label={`Score breakdown for ${founder.name}: ${match.score} out of 100`}
                      onClick={() =>
                        setOpenScoreId((prev) =>
                          prev === founder.id ? null : founder.id
                        )
                      }
                      className="rounded-xl border border-slate-200/90 bg-white/90 px-3 py-1.5 text-center shadow-2xs transition-all hover:border-emerald-700 focus:border-emerald-700 focus:outline-none"
                    >
                      <span className="font-mono-meta text-lg font-bold tabular-nums text-slate-950">
                        {match.score}
                      </span>
                      <span className="block font-mono-meta text-[10px] text-slate-400">
                        SCORE
                      </span>
                    </button>

                    <div
                      className={`pointer-events-none absolute left-0 top-full z-20 mt-2 w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-xl transition-all duration-150 md:left-auto md:right-0 ${
                        openScoreId === founder.id
                          ? "visible opacity-100"
                          : "invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
                      }`}
                    >
                      <p className="eyebrow border-b border-slate-100 pb-1.5 text-slate-500">
                        Score Breakdown
                      </p>
                      <dl className="mt-2 space-y-1.5 text-xs">
                        {FEATURE_META.map((f) => {
                          const pts = match.scoreBreakdown[f.key] ?? 0;
                          const maxPts = MATCH_WEIGHTS[f.key];
                          return (
                            <div
                              key={f.key}
                              className="flex items-center justify-between font-mono-meta"
                            >
                              <dt className="text-slate-600">{f.label}</dt>
                              <dd
                                className={
                                  pts > 0
                                    ? "font-semibold text-emerald-800"
                                    : "text-slate-400"
                                }
                              >
                                {pts} / {maxPts}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    </div>
                  </div>

                  <div className="flex flex-row gap-2 md:flex-col md:gap-1.5">
                    <Link
                      href={`/founders/${founder.id}`}
                      className="rounded-lg bg-[#0F3D2E] px-3.5 py-1.5 text-center text-xs font-semibold text-white transition-colors hover:bg-[#14533F]"
                    >
                      Inspect
                    </Link>
                    <Link
                      href={`/outreach/${founder.id}`}
                      className="rounded-lg border border-slate-200 bg-white/85 px-3.5 py-1 text-center text-xs font-medium text-slate-800 transition-colors hover:bg-white"
                    >
                      Draft
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
