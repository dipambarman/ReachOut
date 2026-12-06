import Link from "next/link";
import { getProviderDiagnostics } from "@/lib/providers";
import { getSeedData } from "@/lib/seed";

export const dynamic = "force-dynamic";

const DISCOVERY_STAGES = [
  {
    step: "01",
    title: "Domain Pattern Inference",
    desc: "Scans provided public company pages for any @domain address to detect naming conventions (first.last, f.last, first).",
  },
  {
    step: "02",
    title: "GitHub Commit Authors",
    desc: "Queries public GitHub repositories via the public API while strictly ignoring noreply addresses and respecting rate limits.",
  },
  {
    step: "03",
    title: "npm & PyPI Maintainers",
    desc: "Cross-checks public package registries for maintainer emails tied to the startup domain.",
  },
  {
    step: "04",
    title: "Pattern Generation",
    desc: "Generates standard business patterns (first@, first.last@, firstl@, f.last@) as baseline candidates.",
  },
  {
    step: "05",
    title: "Read-Only Verification",
    desc: "Runs syntax, MX lookup, SMTP RCPT TO, and catch-all probing without ever sending mail, outputting confidence 0–1.",
  },
];

export default function AboutPage() {
  const diagnostics = getProviderDiagnostics();
  const seed = getSeedData();
  const verifiedCount = seed.founders.filter(
    (f) => f.emailStatus === "verified"
  ).length;

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="flex flex-col justify-between gap-6 border-b border-slate-200/70 pb-8 md:flex-row md:items-end">
        <div>
          <p className="eyebrow text-emerald-800">
            Platform Architecture &amp; Governance
          </p>
          <h1 className="font-display mt-2 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
            Provenance-first cold outreach
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
            Reachout is engineered around zero-hallucination outreach: every
            match score, founder address, and email sentence maps transparently
            to verifiable source data.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/health"
            className="rounded-xl border border-white/90 bg-white/80 px-4 py-2 font-mono-meta text-xs font-medium text-slate-800 shadow-xs backdrop-blur-md hover:bg-white"
          >
            Inspect /health JSON ↗
          </Link>
          <Link
            href="/matches"
            className="rounded-xl bg-gradient-to-r from-[#0F3D2E] to-[#14533F] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:shadow-md"
          >
            Open Matches →
          </Link>
        </div>
      </section>

      {/* Live Telemetry Strip */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Active Runtime Mode</p>
          <p className="font-mono-meta mt-1.5 text-xl font-bold uppercase text-emerald-800">
            {diagnostics.mode}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Configured via <code className="font-mono-meta">APP_MODE</code>
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">LLM Engine</p>
          <p className="font-mono-meta mt-1.5 text-xl font-bold text-slate-950">
            {diagnostics.llmProvider}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {diagnostics.mode === "hosted"
              ? "Zero-key deterministic drafts"
              : "Local Ollama + template fallback"}
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Test Mailer</p>
          <p className="font-mono-meta mt-1.5 text-xl font-bold text-slate-950">
            {diagnostics.mailer === "ethereal" ? "Ethereal" : "Mailpit SMTP"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {diagnostics.mode === "hosted"
              ? "Locked to Ethereal preview inbox"
              : "Locked to TEST_RECIPIENT"}
          </p>
        </div>
        <div className="surface-card p-5">
          <p className="eyebrow text-slate-400">Founder Directory</p>
          <p className="font-mono-meta mt-1.5 text-xl font-bold text-slate-950">
            {seed.founders.length} founders
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {verifiedCount} verified • {seed.startups.length} startups
          </p>
        </div>
      </section>

      {/* Dual Mode Comparison Matrix */}
      <section className="surface-card overflow-hidden">
        <div className="border-b border-slate-200/70 bg-white/40 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-950">
            Dual-Mode Architecture (Hosted vs. Full)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Serverless Vercel deployments run with zero secrets while local
            Docker Compose runs the full Ollama + Mailpit stack.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/70 bg-white/60 text-xs text-slate-500">
              <tr>
                <th className="px-6 py-3 font-medium">Capability</th>
                <th
                  className={`px-6 py-3 font-semibold ${
                    diagnostics.mode === "hosted"
                      ? "bg-emerald-500/10 text-emerald-900"
                      : ""
                  }`}
                >
                  Hosted Mode {diagnostics.mode === "hosted" ? "(Active)" : ""}
                </th>
                <th
                  className={`px-6 py-3 font-semibold ${
                    diagnostics.mode === "full"
                      ? "bg-amber-500/10 text-amber-900"
                      : ""
                  }`}
                >
                  Full Mode {diagnostics.mode === "full" ? "(Active)" : ""}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-xs">
              <tr>
                <td className="px-6 py-3.5 font-semibold text-slate-900">
                  CV PDF Extraction
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Browser <code className="font-mono-meta">pdf.js</code> +
                  section-aware rules parser
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Browser <code className="font-mono-meta">pdf.js</code> + local
                  Ollama JSON structuring
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3.5 font-semibold text-slate-900">
                  Email Drafting
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Deterministic{" "}
                  <code className="font-mono-meta">TemplateProvider</code> +
                  strict Claims Check
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  <code className="font-mono-meta">OllamaProvider</code> +
                  strict Claims Check
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3.5 font-semibold text-slate-900">
                  Safe Test Sending
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Runtime Ethereal inbox + preview URL (5 sends/hr/IP)
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Local Mailpit SMTP (locked to{" "}
                  <code className="font-mono-meta">TEST_RECIPIENT</code>)
                </td>
              </tr>
              <tr>
                <td className="px-6 py-3.5 font-semibold text-slate-900">
                  User State
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Static JSON bundle + IndexedDB + JSON Export/Import
                </td>
                <td className="px-6 py-3.5 text-slate-600">
                  Static JSON bundle + IndexedDB + JSON Export/Import
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 5-Stage Email Discovery Pipeline */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-950">
            5-Stage Offline Email Discovery Pipeline
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Executed offline via{" "}
            <code className="font-mono-meta">npm run find-emails</code> into{" "}
            <code className="font-mono-meta">
              data/founder-emails.verified.json
            </code>
            .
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

      {/* Compliance Charter */}
      <section className="surface-subtle p-6">
        <h2 className="text-base font-semibold text-slate-950">
          Compliance &amp; Anti-Spam Guarantees
        </h2>
        <div className="mt-4 grid gap-4 text-xs leading-relaxed text-slate-600 md:grid-cols-3">
          <div>
            <p className="font-semibold text-slate-900">
              1. Public Business Data Only
            </p>
            <p className="mt-1">
              Every startup and founder requires a valid{" "}
              <code className="font-mono-meta">sourceUrl</code>. LinkedIn URLs
              are stored strictly as outbound links and are never scraped.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">2. Hard Send Guard</p>
            <p className="mt-1">
              Server routes enforce recipient matching (Ethereal inbox in hosted
              mode, <code className="font-mono-meta">TEST_RECIPIENT</code> in
              full mode) and block sending whenever any claim is unsupported.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">
              3. Opt-Out &amp; Instant Purge
            </p>
            <p className="mt-1">
              Any founder profile can be opted out and deleted from local state
              in one click, and all IndexedDB data can be exported or purged from
              the footer.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
