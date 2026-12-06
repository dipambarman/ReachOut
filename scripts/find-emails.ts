import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { EmailEvidenceItem, EmailStatus, SeedBundle } from "../lib/schemas";

const execFileAsync = promisify(execFile);

export interface EmailFinderTarget {
  founderId?: string;
  founderName: string;
  domain: string;
  companyName?: string;
  githubOrg?: string;
  publicUrls: string[];
}

export interface EmailCandidateScore {
  address: string;
  status: EmailStatus;
  confidenceScore: number;
  evidence: EmailEvidenceItem[];
}

export interface EmailFinderResult {
  founderId?: string;
  founderName: string;
  domain: string;
  bestAddress: string | null;
  status: EmailStatus;
  confidenceScore: number;
  evidence: EmailEvidenceItem[];
  checkedAt: string;
  candidates: EmailCandidateScore[];
}

type PatternKind = "first" | "first.last" | "firstl" | "f.last";

const EmailSyntaxSchema = z.string().email();
const USER_AGENT = "ReachoutEmailDiscovery/0.2 (public-metadata-only)";

function clamp01(val: number): number {
  return Math.round(Math.max(0, Math.min(1, val)) * 100) / 100;
}

function splitNameParts(founderName: string): { first: string; last: string } {
  const clean = founderName
    .replace(/^\[SAMPLE\]\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  return {
    first: parts[0] ?? "",
    last: parts.length > 1 ? parts[parts.length - 1] : "",
  };
}

export function generateEmailPatterns(
  founderName: string,
  domain: string
): { address: string; pattern: PatternKind }[] {
  const { first, last } = splitNameParts(founderName);
  const cleanDomain = domain.trim().toLowerCase();
  if (!first || !cleanDomain) return [];

  const list: { address: string; pattern: PatternKind }[] = [
    { address: `${first}@${cleanDomain}`, pattern: "first" },
  ];
  if (last) {
    list.push({ address: `${first}.${last}@${cleanDomain}`, pattern: "first.last" });
    list.push({ address: `${first}${last[0]}@${cleanDomain}`, pattern: "firstl" });
    list.push({ address: `${first[0]}.${last}@${cleanDomain}`, pattern: "f.last" });
  }
  return list;
}

export function inferPatternFromLocalPart(localPart: string): PatternKind | null {
  const lp = localPart.toLowerCase();
  if (/^[a-z]{2,}\.[a-z]{2,}$/.test(lp)) return "first.last";
  if (/^[a-z]\.[a-z]{2,}$/.test(lp)) return "f.last";
  if (/^[a-z]{3,}$/.test(lp)) return "first";
  return null;
}

function applyPattern(
  pattern: PatternKind,
  founderName: string,
  domain: string
): string | null {
  const found = generateEmailPatterns(founderName, domain).find(
    (p) => p.pattern === pattern
  );
  return found ? found.address : null;
}

export function isIgnoredEmail(email: string): boolean {
  const lower = email.toLowerCase();
  return (
    lower.includes("noreply") ||
    lower.includes("no-reply") ||
    lower.endsWith("@users.noreply.github.com") ||
    lower.startsWith("support@") ||
    lower.startsWith("info@") ||
    lower.startsWith("hello@") ||
    lower.startsWith("careers@")
  );
}

function isDisallowedScrapeUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.includes("linkedin.com");
  } catch {
    return true;
  }
}

async function fetchJsonWithRateLimit(
  url: string,
  headers: Record<string, string> = {}
): Promise<unknown | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT, ...headers },
    });
    clearTimeout(timer);

    const remaining = res.headers.get("x-ratelimit-remaining");
    if (res.status === 403 || res.status === 429 || remaining === "0") {
      return null;
    }
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Stage A: Collect public emails at @domain from provided URLs and infer domain naming pattern.
 */
async function stageCompanyPatternInference(
  target: EmailFinderTarget,
  addCandidate: (address: string, item: EmailEvidenceItem) => void
) {
  const cleanDomain = target.domain.toLowerCase();
  const { first, last } = splitNameParts(target.founderName);
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const discoveredAtDomain: { email: string; url: string }[] = [];

  for (const url of target.publicUrls) {
    if (isDisallowedScrapeUrl(url)) continue;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": USER_AGENT },
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const html = await res.text();
      const matches = html.match(emailRegex) ?? [];
      for (const m of matches) {
        const lower = m.toLowerCase();
        if (lower.endsWith(`@${cleanDomain}`)) {
          discoveredAtDomain.push({ email: lower, url });
        }
      }
    } catch {
      // Skip unreachable URL cleanly
    }
  }

  for (const hit of discoveredAtDomain) {
    const localPart = hit.email.split("@")[0] ?? "";
    const matchesFounder =
      (first && localPart.includes(first)) || (last && localPart.includes(last));

    if (matchesFounder && !isIgnoredEmail(hit.email)) {
      addCandidate(hit.email, {
        source: hit.url,
        method: "publicPageDirect",
        detail: `Found founder email directly on public URL`,
        contribution: 0.4,
      });
      continue;
    }

    // Colleague email -> infer domain pattern
    if (!isIgnoredEmail(hit.email)) {
      const inferred = inferPatternFromLocalPart(localPart);
      if (inferred) {
        const derived = applyPattern(inferred, target.founderName, cleanDomain);
        if (derived) {
          addCandidate(derived, {
            source: hit.url,
            method: "companyPatternInference",
            detail: `Inferred "${inferred}" pattern from public ${hit.email}`,
            contribution: 0.25,
          });
        }
      }
    }
  }
}

/**
 * Stage B: GitHub public API commit-author emails (ignores noreply addresses).
 */
async function stageGitHubCommitEmails(
  target: EmailFinderTarget,
  addCandidate: (address: string, item: EmailEvidenceItem) => void
) {
  const cleanDomain = target.domain.toLowerCase();
  if (cleanDomain.endsWith(".example") || cleanDomain === "example.com") return;

  const orgCandidate =
    target.githubOrg ||
    cleanDomain.split(".")[0]?.replace(/[^a-z0-9-]/gi, "") ||
    "";
  if (!orgCandidate) return;

  const ghHeaders = { Accept: "application/vnd.github+json" };
  const reposData = (await fetchJsonWithRateLimit(
    `https://api.github.com/users/${encodeURIComponent(orgCandidate)}/repos?sort=updated&per_page=3`,
    ghHeaders
  )) as { full_name?: string }[] | null;

  if (!Array.isArray(reposData)) return;

  const { first, last } = splitNameParts(target.founderName);
  for (const repo of reposData.slice(0, 2)) {
    if (!repo.full_name) continue;
    const commits = (await fetchJsonWithRateLimit(
      `https://api.github.com/repos/${repo.full_name}/commits?per_page=5`,
      ghHeaders
    )) as
      | { commit?: { author?: { name?: string; email?: string } } }[]
      | null;
    if (!Array.isArray(commits)) continue;

    for (const c of commits) {
      const authorEmail = c.commit?.author?.email?.trim().toLowerCase() ?? "";
      const authorName = c.commit?.author?.name?.trim().toLowerCase() ?? "";
      if (!authorEmail || isIgnoredEmail(authorEmail)) continue;

      const domainMatch = authorEmail.endsWith(`@${cleanDomain}`);
      const nameMatch =
        (first && authorName.includes(first)) ||
        (last && authorName.includes(last));

      if (domainMatch && nameMatch) {
        addCandidate(authorEmail, {
          source: `https://github.com/${repo.full_name}`,
          method: "githubCommitAuthor",
          detail: `Matched commit author "${c.commit?.author?.name}" in ${repo.full_name}`,
          contribution: 0.3,
        });
      }
    }
  }
}

/**
 * Stage C: npm & PyPI public maintainer metadata.
 */
async function stagePackageMaintainers(
  target: EmailFinderTarget,
  addCandidate: (address: string, item: EmailEvidenceItem) => void
) {
  const cleanDomain = target.domain.toLowerCase();
  if (cleanDomain.endsWith(".example") || cleanDomain === "example.com") return;

  const stem = cleanDomain.split(".")[0] || "";
  if (!stem) return;

  // 1. npm registry public search
  const npmData = (await fetchJsonWithRateLimit(
    `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(stem)}&size=3`
  )) as {
    objects?: {
      package?: {
        name?: string;
        publisher?: { email?: string; username?: string };
        maintainers?: { email?: string; username?: string }[];
      };
    }[];
  } | null;

  for (const obj of npmData?.objects ?? []) {
    const pkg = obj.package;
    if (!pkg) continue;
    const emails = [
      pkg.publisher?.email,
      ...(pkg.maintainers?.map((m) => m.email) ?? []),
    ].filter((e): e is string => Boolean(e));

    for (const rawEmail of emails) {
      const email = rawEmail.toLowerCase();
      if (!isIgnoredEmail(email) && email.endsWith(`@${cleanDomain}`)) {
        addCandidate(email, {
          source: `https://www.npmjs.com/package/${pkg.name}`,
          method: "npmMaintainerMetadata",
          detail: `Maintainer email on npm package "${pkg.name}"`,
          contribution: 0.25,
        });
      }
    }
  }

  // 2. PyPI JSON metadata
  const pypiData = (await fetchJsonWithRateLimit(
    `https://pypi.org/pypi/${encodeURIComponent(stem)}/json`
  )) as {
    info?: { author_email?: string; maintainer_email?: string };
  } | null;

  const pypiEmails = [
    pypiData?.info?.author_email,
    pypiData?.info?.maintainer_email,
  ]
    .filter(Boolean)
    .join(",")
    .match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);

  for (const rawEmail of pypiEmails ?? []) {
    const email = rawEmail.toLowerCase();
    if (!isIgnoredEmail(email) && email.endsWith(`@${cleanDomain}`)) {
      addCandidate(email, {
        source: `https://pypi.org/project/${stem}/`,
        method: "pypiMaintainerMetadata",
        detail: `Maintainer email in PyPI metadata for "${stem}"`,
        contribution: 0.25,
      });
    }
  }
}

async function lookupBestMx(domain: string): Promise<string | null> {
  if (domain.endsWith(".example") || domain === "example.com") return null;
  try {
    const records = await dns.resolveMx(domain);
    if (!records || records.length === 0) return null;
    records.sort((a, b) => a.priority - b.priority);
    return records[0].exchange;
  } catch {
    return null;
  }
}

async function tryCheckIfEmailExistsCli(email: string): Promise<{
  available: boolean;
  status?: EmailStatus;
  catchAll?: boolean;
  detail?: string;
}> {
  try {
    const { stdout } = await execFileAsync(
      "check-if-email-exists",
      ["--json", email],
      { timeout: 10000 }
    );
    const data = JSON.parse(stdout) as {
      is_reachable?: "safe" | "risky" | "invalid" | "unknown";
      smtp?: { is_catch_all?: boolean };
    };
    const reachable = data.is_reachable ?? "unknown";
    return {
      available: true,
      status:
        reachable === "safe"
          ? "verified"
          : reachable === "risky"
            ? "risky"
            : "unknown",
      catchAll: Boolean(data.smtp?.is_catch_all),
      detail: `check-if-email-exists CLI reported "${reachable}"`,
    };
  } catch {
    return { available: false };
  }
}

/**
 * Read-only SMTP RCPT TO probe (never sends DATA / never sends mail).
 */
function smtpRcptProbe(
  mxHost: string,
  domain: string,
  targetEmail: string
): Promise<"accepted" | "rejected" | "blocked_or_timeout"> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: mxHost, port: 25 });
    let step = 0;
    let buffer = "";
    let settled = false;

    const finish = (res: "accepted" | "rejected" | "blocked_or_timeout") => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(5000, () => finish("blocked_or_timeout"));
    socket.on("error", () => finish("blocked_or_timeout"));

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!/^\d{3}\s/.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (step === 0 && code === 220) {
          step = 1;
          socket.write(`HELO reachout.local\r\n`);
        } else if (step === 1 && code === 250) {
          step = 2;
          socket.write(`MAIL FROM:<verify@${domain}>\r\n`);
        } else if (step === 2 && code === 250) {
          step = 3;
          socket.write(`RCPT TO:<${targetEmail}>\r\n`);
        } else if (step === 3) {
          socket.write(`QUIT\r\n`);
          if (code === 250 || code === 251) finish("accepted");
          else if (code >= 500) finish("rejected");
          else finish("blocked_or_timeout");
          return;
        } else if (code >= 400) {
          finish("blocked_or_timeout");
          return;
        }
      }
    });
  });
}

export async function runEmailDiscoveryPipeline(
  target: EmailFinderTarget
): Promise<EmailFinderResult> {
  const candidateEvidence = new Map<string, EmailEvidenceItem[]>();

  const addCandidate = (address: string, item: EmailEvidenceItem) => {
    const norm = address.trim().toLowerCase();
    if (!norm) return;
    const list = candidateEvidence.get(norm) ?? [];
    if (!list.some((e) => e.method === item.method && e.source === item.source)) {
      list.push(item);
      candidateEvidence.set(norm, list);
    }
  };

  // Stages A, B, C
  await stageCompanyPatternInference(target, addCandidate);
  await stageGitHubCommitEmails(target, addCandidate);
  await stagePackageMaintainers(target, addCandidate);

  // Stage D: Pattern candidates
  for (const pat of generateEmailPatterns(target.founderName, target.domain)) {
    addCandidate(pat.address, {
      source: target.domain,
      method: `pattern:${pat.pattern}`,
      detail: `Generated standard "${pat.pattern}" email pattern`,
      contribution: 0.05,
    });
  }

  // Stage E: Syntax, MX, Catch-all, SMTP RCPT verification
  const mxHost = await lookupBestMx(target.domain);
  let catchAll: boolean | null = null;
  if (mxHost) {
    const probe = await smtpRcptProbe(
      mxHost,
      target.domain,
      `reachout-catchall-${Date.now()}@${target.domain}`
    );
    if (probe === "accepted") catchAll = true;
    else if (probe === "rejected") catchAll = false;
  }

  const scoredCandidates: EmailCandidateScore[] = [];

  for (const [address, baseEvidence] of candidateEvidence.entries()) {
    const evidence: EmailEvidenceItem[] = [...baseEvidence];
    const syntaxValid = EmailSyntaxSchema.safeParse(address).success;

    if (!syntaxValid) {
      evidence.push({
        source: "syntax",
        method: "syntaxCheck",
        detail: "Failed email syntax check",
        contribution: -0.5,
      });
      scoredCandidates.push({
        address,
        status: "unknown",
        confidenceScore: 0,
        evidence,
      });
      continue;
    }

    if (!mxHost) {
      evidence.push({
        source: target.domain,
        method: "mxLookup",
        detail: `No MX records resolved for ${target.domain}`,
        contribution: 0,
      });
      const baseSum = evidence.reduce((acc, e) => acc + e.contribution, 0);
      const hasStrongSource = evidence.some((e) => e.contribution >= 0.25);
      scoredCandidates.push({
        address,
        status: hasStrongSource ? "risky" : "unknown",
        confidenceScore: clamp01(baseSum),
        evidence,
      });
      continue;
    }

    evidence.push({
      source: mxHost,
      method: "mxLookup",
      detail: `Resolved primary MX ${mxHost}`,
      contribution: 0.1,
    });

    const cli = await tryCheckIfEmailExistsCli(address);
    let status: EmailStatus = "unknown";

    if (cli.available) {
      const contrib =
        cli.status === "verified" ? 0.4 : cli.status === "risky" ? 0.1 : -0.2;
      evidence.push({
        source: "check-if-email-exists",
        method: "smtpVerification",
        detail: cli.detail ?? "Verified via check-if-email-exists CLI",
        contribution: contrib,
      });
      status = cli.status ?? "unknown";
    } else {
      const smtp = await smtpRcptProbe(mxHost, target.domain, address);
      if (smtp === "accepted") {
        if (catchAll) {
          evidence.push({
            source: mxHost,
            method: "smtpCatchAll",
            detail: `MX accepted RCPT TO, but domain ${target.domain} is catch-all`,
            contribution: 0.1,
          });
          status = "risky";
        } else {
          evidence.push({
            source: mxHost,
            method: "smtpRcpt",
            detail: `MX ${mxHost} accepted RCPT TO on non-catch-all domain`,
            contribution: 0.4,
          });
          status = "verified";
        }
      } else if (smtp === "rejected") {
        evidence.push({
          source: mxHost,
          method: "smtpRcpt",
          detail: `MX ${mxHost} rejected RCPT TO (5xx)`,
          contribution: -0.3,
        });
        status = "unknown";
      } else {
        evidence.push({
          source: mxHost,
          method: "smtpRcpt",
          detail:
            "SMTP port 25 probe blocked or timed out (common on residential networks)",
          contribution: 0,
        });
        const hasPublicSignal = evidence.some((e) => e.contribution >= 0.25);
        status = hasPublicSignal ? "risky" : "unknown";
      }
    }

    const total = clamp01(evidence.reduce((acc, e) => acc + e.contribution, 0));
    scoredCandidates.push({
      address,
      status,
      confidenceScore: total,
      evidence,
    });
  }

  scoredCandidates.sort((a, b) => b.confidenceScore - a.confidenceScore);
  const top = scoredCandidates[0] ?? null;

  return {
    founderId: target.founderId,
    founderName: target.founderName,
    domain: target.domain,
    bestAddress: top?.address ?? null,
    status: top?.status ?? "unknown",
    confidenceScore: top?.confidenceScore ?? 0,
    evidence: top?.evidence ?? [],
    checkedAt: new Date().toISOString(),
    candidates: scoredCandidates,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const outIdx = args.indexOf("--out");
  const domainIdx = args.indexOf("--domain");
  const nameIdx = args.indexOf("--name");
  const urlsIdx = args.indexOf("--urls");

  let targets: EmailFinderTarget[] = [];

  if (domainIdx >= 0 && nameIdx >= 0) {
    targets = [
      {
        founderName: args[nameIdx + 1] || "",
        domain: args[domainIdx + 1] || "",
        publicUrls: urlsIdx >= 0 ? (args[urlsIdx + 1] || "").split(",") : [],
      },
    ];
  } else {
    const inputPath =
      inputIdx >= 0 && args[inputIdx + 1]
        ? path.resolve(args[inputIdx + 1])
        : path.resolve("data/seed.json");
    const raw = JSON.parse(fs.readFileSync(inputPath, "utf8")) as
      | SeedBundle
      | EmailFinderTarget[];

    if (Array.isArray(raw)) {
      targets = raw;
    } else {
      const startupMap = new Map(raw.startups.map((s) => [s.id, s]));
      targets = raw.founders.map((f) => {
        const s = startupMap.get(f.startupId);
        return {
          founderId: f.id,
          founderName: f.name,
          domain: s?.domain || "",
          companyName: s?.name,
          publicUrls: [...(f.sourceUrls || []), ...(s?.sourceUrls || [])],
        };
      });
    }
  }

  const results: EmailFinderResult[] = [];
  for (const target of targets) {
    if (!target.domain || !target.founderName) continue;
    results.push(await runEmailDiscoveryPipeline(target));
  }

  const verifiedSnapshot = {
    generatedAt: new Date().toISOString(),
    records: results
      .filter((r) => Boolean(r.founderId))
      .map((r) => ({
        founderId: r.founderId!,
        address: r.bestAddress ?? "",
        status: r.status,
        confidenceScore: r.confidenceScore,
        evidence: r.evidence,
        checkedAt: r.checkedAt,
      })),
  };

  if (args.includes("--write-verified")) {
    const verifiedPath = path.resolve("data/founder-emails.verified.json");
    fs.writeFileSync(
      verifiedPath,
      JSON.stringify(verifiedSnapshot, null, 2) + "\n",
      "utf8"
    );
    console.log(`Wrote verified snapshot to data/founder-emails.verified.json`);
  }

  const outputJson = JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      complianceNote:
        "Public business contact discovery only. Respects site terms and API rate limits; skips LinkedIn; never sends mail. Outbound SMTP port 25 probes may be blocked on residential networks.",
      results,
    },
    null,
    2
  );

  if (outIdx >= 0 && args[outIdx + 1]) {
    fs.writeFileSync(path.resolve(args[outIdx + 1]), outputJson + "\n", "utf8");
    console.log(`Wrote email verification report to ${args[outIdx + 1]}`);
  } else {
    console.log(outputJson);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
