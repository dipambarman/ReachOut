import Link from "next/link";
import { MATCH_WEIGHTS } from "@/config/weights";
import { getSeedData } from "@/lib/seed";

export const dynamic = "force-dynamic";

const DISCOVERY_STAGES = [
  {
    step: "01",
    title: "Company Site & Pattern Inference",
    desc: "Scans official company pages and source URLs for published @domain emails while ignoring generic role addresses.",
  },
  {
    step: "02",
    title: "GitHub Commit Authors",
    desc: "Queries public repositories via the GitHub API to match commit author emails tied to the startup domain.",
  },
  {
    step: "03",
    title: "npm & PyPI Maintainers",
    desc: "Cross-checks public package registries for maintainer emails published under the startup domain.",
  },
  {
    step: "04",
    title: "Name Permutations",
    desc: "Builds standard business candidates (first@, first.last@, firstl@, f.last@, plus middle-name and alias variants).",
  },
  {
    step: "05",
    title: "MX & Read-Only SMTP",
    desc: "Validates syntax, resolves MX records, probes catch-all behavior and RCPT TO without sending mail, and logs policy blocks honestly.",
  },
];

const SCORING_FACTORS = [
  {
    label: "Skills & Tech Stack Overlap",
    weight: MATCH_WEIGHTS.skills,
    detail: "Matches your verified CV skills against each startup's stack and product description.",
  },
  {
    label: "Past Company & Domain Signal",
    weight: MATCH_WEIGHTS.pastCompany,
    detail: "Identifies shared past employers or aligned operating sectors without inventing connections.",
  },
  {
    label: "Sector & Interest Alignment",
    weight: MATCH_WEIGHTS.sectorAndInterest,
    detail: "Scores fit between your target sectors/interests and the startup's focus area.",
  },
  {
    label: "College & Alumni Connection",
    weight: MATCH_WEIGHTS.college,
    detail: "Highlights shared alma mater or engineering/management institution tier.",
  },
  {
    label: "City & Hub Match",
    weight: MATCH_WEIGHTS.city,
    detail: "Normalizes aliases (Bengaluru/BLR, Delhi NCR/Gurugram) across multi-city startups.",
  },
  {
    label: "Funding Stage Preference",
    weight: MATCH_WEIGHTS.stage,
    detail: "Weights Pre-Seed, Seed, Series A+, and growth-stage targets based on your preference.",
  },
];

export default function AboutPage() {
  const seed = getSeedData();
  const verifiedCount = seed.founders.filter(
    (f) => f.emailStatus === "verified"
  ).length;
  const riskyCount = seed.founders.filter(
    (f) => f.emailStatus === "risky"
  ).length;

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="flex flex-col justify-between gap-6 border-b border-slate-200/70 pb-8 md:flex-row md:items-end">
        <div>
          <p className="eyebrow text-emerald-800">
            Methodology &amp; Transparency
          </p>
          <h1 className="font-display mt-2 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
            Provenance-first founder outreach
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
            Every match score, email confidence rating, and drafted sentence in
            Reachout traces back to verifiable source data—never invented
            claims or unverified guesses.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/"
            className="rounded-xl border border-slate-200/90 bg-white/85 px-4 py-2 text-xs font-semibold text-slate-800 shadow-xs backdrop-blur-md transition-colors hover:bg-white"
          >
            Configure Profile
          </Link>
          <Link
            href="/matches"
            className="rounded-xl bg-gradient-to-r from-[#0F3D2E] to-[#14533F] px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:shadow-md"
          >
            Open Matches →
          </Link>
        </div>
      </section>

      {/* Product Metrics Strip */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Curated Startup Pool</p>
          <p className="font-mono-meta mt-1.5 text-2xl font-bold text-slate-950">
            {seed.startups.length} startups
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Source-cited Indian tech teams
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Founder Directory</p>
          <p className="font-mono-meta mt-1.5 text-2xl font-bold text-slate-950">
            {seed.founders.length} founders
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {verifiedCount} verified • {riskyCount} pattern-inferred
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Ranking Rubric</p>
          <p className="font-mono-meta mt-1.5 text-2xl font-bold text-emerald-800">
            100 pts
          </p>
          <p className="mt-1 text-xs text-slate-500">
            6 explainable weighted factors
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Outreach Safety</p>
          <p className="font-mono-meta mt-1.5 text-2xl font-bold text-slate-950">
            Claims-locked
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Sentence verification + sandbox send
          </p>
        </div>
      </section>

      {/* Transparent Match Scoring Rubric */}
      <section className="surface-card overflow-hidden">
        <div className="border-b border-slate-200/70 bg-white/50 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-950">
            Explainable 100-Point Match Rubric
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            No black-box rankings—missing founder fields are skipped cleanly
            rather than penalized or guessed.
          </p>
        </div>
        <div className="grid gap-4 p-6 md:grid-cols-2">
          {SCORING_FACTORS.map((factor) => (
            <div
              key={factor.label}
              className="rounded-xl border border-slate-200/80 bg-white/70 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  {factor.label}
                </span>
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-mono-meta text-xs font-semibold text-emerald-900">
                  {factor.weight} pts
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0F3D2E] to-[#10B981]"
                  style={{ width: `${Math.round((factor.weight / 24) * 100)}%` }}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {factor.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5-Stage Email Discovery Pipeline */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-950">
            5-Stage Email Discovery &amp; Verification Pipeline
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Each founder address carries its confidence score, timestamps, and
            full verification audit trail.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {DISCOVERY_STAGES.map((stage) => (
            <div key={stage.step} className="surface-card p-4">
              <span className="eyebrow text-emerald-800">
                Stage {stage.step}
              </span>
              <h3 className="mt-1.5 text-sm font-semibold text-slate-950">
                {stage.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {stage.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy & Compliance Charter */}
      <section className="surface-subtle p-6">
        <h2 className="text-base font-semibold text-slate-950">
          Privacy, Accuracy &amp; Send Guarantees
        </h2>
        <div className="mt-4 grid gap-4 text-xs leading-relaxed text-slate-600 md:grid-cols-3">
          <div>
            <p className="font-semibold text-slate-900">
              1. Client-Side Resume Privacy
            </p>
            <p className="mt-1">
              Your PDF is read in your browser using{" "}
              <code className="font-mono-meta">pdf.js</code>. Standard parsing
              runs client-side; optional server-side AI parsing is never logged
              or stored. Local profile state uses IndexedDB with one-click
              export and purge controls.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">
              2. Strict Claims Verification
            </p>
            <p className="mt-1">
              Every sentence in your draft is checked against stored overlaps
              and profile facts; unsupported company or metric claims block test
              sending until edited.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">
              3. Public Business Data &amp; Sandbox Sends
            </p>
            <p className="mt-1">
              All startup facts require cited public URLs, LinkedIn links are
              never scraped, and test sends route strictly to safe preview
              inboxes rather than real founders.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
