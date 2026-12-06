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

export function splitNameParts(founderName: string): {
  first: string;
  middle: string;
  last: string;
  aliases: string[];
} {
  const aliases: string[] = [];
  const parenRegex = /\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(founderName)) !== null) {
    const inside = match[1].toLowerCase().replace(/[^a-z\s]/g, " ").trim();
    for (const token of inside.split(/\s+/)) {
      if (token.length >= 2) aliases.push(token);
    }
  }

  const withoutParens = founderName.replace(/\([^)]*\)/g, " ");
  const clean = withoutParens
    .replace(/^\[SAMPLE\]\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  return {
    first: parts[0] ?? "",
    middle: parts.length >= 3 ? parts[1] : "",
    last: parts.length > 1 ? parts[parts.length - 1] : "",
    aliases,
  };
}

export function generateEmailPatterns(
  founderName: string,
  domain: string
): { address: string; pattern: PatternKind }[] {
  const { first, middle, last, aliases } = splitNameParts(founderName);
  const cleanDomain = domain.trim().toLowerCase();
  if (!first || !cleanDomain) return [];

  const list: { address: string; pattern: PatternKind }[] = [];
  const seen = new Set<string>();
  const push = (address: string, pattern: PatternKind) => {
    if (!seen.has(address)) {
      seen.add(address);
      list.push({ address, pattern });
    }
  };

  push(`${first}@${cleanDomain}`, "first");
  if (last) {
    push(`${first}.${last}@${cleanDomain}`, "first.last");
    push(`${first}${last[0]}@${cleanDomain}`, "firstl");
    push(`${first[0]}.${last}@${cleanDomain}`, "f.last");
  }
  if (middle) {
    push(`${first}.${middle}@${cleanDomain}`, "first.last");
    push(`${first}${middle}@${cleanDomain}`, "first");
  }
  for (const alias of aliases) {
    if (alias !== first) {
      push(`${alias}@${cleanDomain}`, "first");
      if (last) {
        push(`${alias}.${last}@${cleanDomain}`, "first.last");
      }
    }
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
  const local = lower.split("@")[0] ?? "";
  return (
    lower.includes("noreply") ||
    lower.includes("no-reply") ||
    lower.endsWith("@users.noreply.github.com") ||
    [
      "support",
      "info",
      "hello",
      "careers",
      "privacy",
      "security",
      "contact",
      "sales",
      "admin",
      "press",
      "team",
      "hi",
      "hr",
      "jobs",
      "india",
      "legal",
      "partnerships",
      "partnership",
      "founders",
      "founder",
      "office",
      "mail",
      "media",
      "investor",
      "investors",
      "demo",
      "billing",
      "connect",
      "enquiries",
      "enquiry",
      "inquiry",
      "feedback",
      "community",
      "research",
    ].includes(local)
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

interface DomainCrawlResult {
  discoveredEmails: { email: string; url: string }[];
  githubOrgs: string[];
}

const domainCrawlCache = new Map<string, Promise<DomainCrawlResult>>();

function isCompanyDomainUrl(url: string, domain: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
  } catch {
    return false;
  }
}

async function crawlPublicUrlsForDomain(
  domain: string,
  extraUrls: string[]
): Promise<DomainCrawlResult> {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const ghRegex = /https?:\/\/github\.com\/([a-zA-Z0-9_-]+)/gi;
  const candidateUrls = Array.from(
    new Set([
      ...(domain.endsWith(".example") || domain === "example.com"
        ? []
        : [
            `https://${domain}`,
            `https://${domain}/about`,
            `https://${domain}/contact`,
            `https://${domain}/team`,
          ]),
      ...extraUrls,
    ])
  ).filter((u) => u && !isDisallowedScrapeUrl(u));

  const discoveredEmails: { email: string; url: string }[] = [];
  const githubOrgs = new Set<string>();
  const seenEmailSource = new Set<string>();

  await Promise.all(
    candidateUrls.map(async (url) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { "User-Agent": USER_AGENT },
        });
        clearTimeout(timer);
        if (!res.ok) return;

        const html = await res.text();
        for (const m of html.match(emailRegex) ?? []) {
          const lower = m.toLowerCase();
          if (lower.endsWith(`@${domain}`)) {
            const key = `${lower}|${url}`;
            if (!seenEmailSource.has(key)) {
              seenEmailSource.add(key);
              discoveredEmails.push({ email: lower, url });
            }
          }
        }
        if (isCompanyDomainUrl(url, domain)) {
          let ghMatch: RegExpExecArray | null;
          while ((ghMatch = ghRegex.exec(html)) !== null) {
            const org = ghMatch[1]?.toLowerCase();
            if (org && !["features", "pricing", "marketplace", "login"].includes(org)) {
              githubOrgs.add(org);
            }
          }
        }
      } catch {
        // Skip unreachable URL cleanly
      }
    })
  );

  return {
    discoveredEmails,
    githubOrgs: Array.from(githubOrgs),
  };
}

function getDomainCrawl(
  domain: string,
  publicUrls: string[]
): Promise<DomainCrawlResult> {
  const key = `${domain}|${publicUrls.slice().sort().join(",")}`;
  const cached = domainCrawlCache.get(key);
  if (cached) return cached;
  const p = crawlPublicUrlsForDomain(domain, publicUrls);
  domainCrawlCache.set(key, p);
  return p;
}

/**
 * Stage A: Collect public emails at @domain from company website + source URLs and infer naming pattern.
 */
async function stageCompanyPatternInference(
  target: EmailFinderTarget,
  addCandidate: (address: string, item: EmailEvidenceItem) => void
): Promise<string[]> {
  const cleanDomain = target.domain.toLowerCase();
  const { first, last, aliases } = splitNameParts(target.founderName);
  const firstNames = [first, ...aliases].filter(Boolean);
  const crawl = await getDomainCrawl(cleanDomain, target.publicUrls);

  for (const hit of crawl.discoveredEmails) {
    const localPart = hit.email.split("@")[0] ?? "";
    const matchesFounder =
      firstNames.some((fn) => localPart.includes(fn)) ||
      (last && localPart.includes(last));

    if (matchesFounder && !isIgnoredEmail(hit.email)) {
      addCandidate(hit.email, {
        source: hit.url,
        method: "publicPageDirect",
        detail: `Found founder email directly on public URL (${hit.url})`,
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

  return crawl.githubOrgs;
}

const githubCommitEmailsCache = new Map<
  string,
  Promise<{ name: string; email: string; repoUrl: string }[]>
>();

async function fetchGitHubOrgCommitAuthors(
  orgCandidates: string[]
): Promise<{ name: string; email: string; repoUrl: string }[]> {
  const key = orgCandidates.join(",");
  const cached = githubCommitEmailsCache.get(key);
  if (cached) return cached;

  const work = (async () => {
    const ghHeaders = { Accept: "application/vnd.github+json" };
    const collected: { name: string; email: string; repoUrl: string }[] = [];
    for (const orgCandidate of orgCandidates) {
      if (!orgCandidate) continue;
      const reposData = (await fetchJsonWithRateLimit(
        `https://api.github.com/users/${encodeURIComponent(orgCandidate)}/repos?sort=updated&per_page=3`,
        ghHeaders
      )) as { full_name?: string }[] | null;

      if (!Array.isArray(reposData)) continue;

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
          const email = c.commit?.author?.email?.trim().toLowerCase() ?? "";
          const name = c.commit?.author?.name?.trim() ?? "";
          if (email && !isIgnoredEmail(email)) {
            collected.push({
              name,
              email,
              repoUrl: `https://github.com/${repo.full_name}`,
            });
          }
        }
      }
      if (collected.length > 0) break;
    }
    return collected;
  })();

  githubCommitEmailsCache.set(key, work);
  return work;
}

/**
 * Stage B: GitHub public API commit-author emails (ignores noreply addresses).
 */
async function stageGitHubCommitEmails(
  target: EmailFinderTarget,
  discoveredOrgs: string[],
  addCandidate: (address: string, item: EmailEvidenceItem) => void
) {
  const cleanDomain = target.domain.toLowerCase();
  if (cleanDomain.endsWith(".example") || cleanDomain === "example.com") return;

  const domainStem = cleanDomain.split(".")[0]?.replace(/[^a-z0-9-]/gi, "") || "";
  const orgCandidates = Array.from(
    new Set([target.githubOrg || "", ...discoveredOrgs, domainStem].filter(Boolean))
  );
  if (orgCandidates.length === 0) return;

  const commits = await fetchGitHubOrgCommitAuthors(orgCandidates);
  const { first, last, aliases } = splitNameParts(target.founderName);
  const firstNames = [first, ...aliases].filter(Boolean);

  for (const c of commits) {
    if (!c.email.endsWith(`@${cleanDomain}`)) continue;
    const authorName = c.name.toLowerCase();
    const nameMatch =
      firstNames.some((fn) => authorName.includes(fn)) ||
      (last && authorName.includes(last));

    if (nameMatch) {
      addCandidate(c.email, {
        source: c.repoUrl,
        method: "githubCommitAuthor",
        detail: `Matched commit author "${c.name}" in ${c.repoUrl.replace("https://github.com/", "")}`,
        contribution: 0.3,
      });
    } else {
      const localPart = c.email.split("@")[0] ?? "";
      const inferred = inferPatternFromLocalPart(localPart);
      if (inferred) {
        const derived = applyPattern(inferred, target.founderName, cleanDomain);
        if (derived) {
          addCandidate(derived, {
            source: c.repoUrl,
            method: "companyPatternInference",
            detail: `Inferred "${inferred}" pattern from GitHub commit author ${c.email}`,
            contribution: 0.25,
          });
        }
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

export type SmtpOutcome =
  | "accepted"
  | "user_rejected"
  | "policy_blocked"
  | "blocked_or_timeout";

export function classifySmtpReply(code: number, replyLine: string): SmtpOutcome {
  if (code === 250 || code === 251) return "accepted";
  const lower = replyLine.toLowerCase();
  if (
    /^5\d{2}\s+5\.7\./.test(lower) ||
    /spamhaus|blacklist|rbl|reputation|client host.*blocked|blocked using|policy|service unavailable|access denied|relay access denied/.test(
      lower
    )
  ) {
    return "policy_blocked";
  }
  if (
    /^5\d{2}\s+5\.1\.(1|10)\b/.test(lower) ||
    code === 551 ||
    code === 553 ||
    /no such user|nosuchuser|user unknown|unknown user|does not exist|recipient not found|mailbox unavailable|invalid recipient/.test(
      lower
    )
  ) {
    return "user_rejected";
  }
  if (code >= 500) return "user_rejected";
  return "blocked_or_timeout";
}

function sanitizeSmtpReply(line: string): string {
  return line
    .replace(/\[[^\]]+\]/g, "[client-ip]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

const mxLookupCache = new Map<string, Promise<string | null>>();

async function lookupBestMx(domain: string): Promise<string | null> {
  if (domain.endsWith(".example") || domain === "example.com") return null;
  const cached = mxLookupCache.get(domain);
  if (cached) return cached;

  const work = (async () => {
    try {
      const records = await dns.resolveMx(domain);
      if (!records || records.length === 0) return null;
      records.sort((a, b) => a.priority - b.priority);
      return records[0].exchange;
    } catch {
      return null;
    }
  })();
  mxLookupCache.set(domain, work);
  return work;
}

let cliBinaryAvailable: boolean | null = null;

async function tryCheckIfEmailExistsCli(email: string): Promise<{
  available: boolean;
  status?: EmailStatus;
  catchAll?: boolean;
  detail?: string;
}> {
  if (cliBinaryAvailable === false) return { available: false };
  try {
    const { stdout } = await execFileAsync(
      "check-if-email-exists",
      ["--json", email],
      { timeout: 10000 }
    );
    cliBinaryAvailable = true;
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
    cliBinaryAvailable = false;
    return { available: false };
  }
}

export interface SmtpProbeEntry {
  outcome: SmtpOutcome;
  reply: string;
}

/**
 * Read-only batched SMTP RCPT TO probe (never sends DATA / never sends mail).
 */
function smtpRcptBatchProbe(
  mxHost: string,
  domain: string,
  targetEmails: string[]
): Promise<Map<string, SmtpProbeEntry>> {
  const results = new Map<string, SmtpProbeEntry>();
  if (targetEmails.length === 0) return Promise.resolve(results);

  return new Promise((resolve) => {
    const socket = net.createConnection({ host: mxHost, port: 25 });
    let step = 0;
    let idx = 0;
    let currentTarget: string | null = null;
    let buffer = "";
    let settled = false;

    const finish = (fallbackOutcome: SmtpOutcome, fallbackReply: string) => {
      if (settled) return;
      settled = true;
      for (const addr of targetEmails) {
        if (!results.has(addr)) {
          results.set(addr, { outcome: fallbackOutcome, reply: fallbackReply });
        }
      }
      socket.destroy();
      resolve(results);
    };

    socket.setTimeout(5000, () =>
      finish("blocked_or_timeout", "SMTP port 25 probe timed out")
    );
    socket.on("error", (err) =>
      finish(
        "blocked_or_timeout",
        `SMTP port 25 error: ${err.message || "connection failed"}`
      )
    );

    const sendNextRcpt = () => {
      if (idx < targetEmails.length) {
        currentTarget = targetEmails[idx++];
        socket.write(`RCPT TO:<${currentTarget}>\r\n`);
      } else {
        socket.write(`QUIT\r\n`);
        finish("blocked_or_timeout", "Session completed");
      }
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!/^\d{3}\s/.test(line)) continue;
        const code = Number(line.slice(0, 3));
        const cleanReply = sanitizeSmtpReply(line);

        if (step === 0 && code === 220) {
          step = 1;
          socket.write(`HELO reachout.local\r\n`);
        } else if (step === 1 && code === 250) {
          step = 2;
          socket.write(`MAIL FROM:<verify@${domain}>\r\n`);
        } else if (step === 2 && code === 250) {
          step = 3;
          sendNextRcpt();
        } else if (step === 3 && currentTarget) {
          const outcome = classifySmtpReply(code, line);
          results.set(currentTarget, { outcome, reply: cleanReply });
          if (outcome === "policy_blocked") {
            socket.write(`QUIT\r\n`);
            finish("policy_blocked", cleanReply);
            return;
          }
          sendNextRcpt();
        } else if (code >= 400) {
          finish(classifySmtpReply(code, line), cleanReply);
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
    const sameDomainMethod =
      item.method === "publicPageDirect" || item.method === "companyPatternInference";
    const itemHost = (() => {
      try {
        return new URL(item.source).hostname;
      } catch {
        return item.source;
      }
    })();
    const alreadyHas = list.some((e) => {
      if (e.method !== item.method) return false;
      if (!sameDomainMethod) return e.source === item.source;
      try {
        return new URL(e.source).hostname === itemHost;
      } catch {
        return e.source === item.source;
      }
    });
    if (!alreadyHas) {
      list.push(item);
      candidateEvidence.set(norm, list);
    }
  };

  // Stages A, B, C
  const discoveredOrgs = await stageCompanyPatternInference(target, addCandidate);
  await stageGitHubCommitEmails(target, discoveredOrgs, addCandidate);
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
  const syntaxValidAddrs = Array.from(candidateEvidence.keys()).filter(
    (addr) => EmailSyntaxSchema.safeParse(addr).success
  );

  let catchAll: boolean | null = null;
  let smtpProbeResults = new Map<string, SmtpProbeEntry>();
  const cliSample =
    mxHost && syntaxValidAddrs.length > 0
      ? await tryCheckIfEmailExistsCli(syntaxValidAddrs[0])
      : { available: false };

  if (mxHost && !cliSample.available && syntaxValidAddrs.length > 0) {
    const catchAllAddr = `reachout-catchall-${Date.now()}@${target.domain}`;
    smtpProbeResults = await smtpRcptBatchProbe(mxHost, target.domain, [
      catchAllAddr,
      ...syntaxValidAddrs,
    ]);
    const catchAllEntry = smtpProbeResults.get(catchAllAddr);
    if (catchAllEntry?.outcome === "accepted") catchAll = true;
    else if (catchAllEntry?.outcome === "user_rejected") catchAll = false;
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

    const hasDirectPublicSource = evidence.some(
      (e) => e.method === "publicPageDirect" || e.method === "githubCommitAuthor"
    );
    const hasInferredPublicSignal = evidence.some((e) => e.contribution >= 0.25);

    const cli = cliSample.available
      ? await tryCheckIfEmailExistsCli(address)
      : { available: false };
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
      const probe = smtpProbeResults.get(address);
      const outcome = probe?.outcome ?? "blocked_or_timeout";
      if (outcome === "accepted") {
        if (catchAll) {
          evidence.push({
            source: mxHost,
            method: "smtpCatchAll",
            detail: `MX accepted RCPT TO (${probe?.reply ?? "250"}), but domain ${target.domain} is catch-all`,
            contribution: hasDirectPublicSource ? 0.25 : 0.1,
          });
          status = hasDirectPublicSource ? "verified" : "risky";
        } else {
          evidence.push({
            source: mxHost,
            method: "smtpRcpt",
            detail: `MX ${mxHost} accepted RCPT TO on non-catch-all domain (${probe?.reply ?? "250"})`,
            contribution: 0.4,
          });
          status = "verified";
        }
      } else if (outcome === "user_rejected") {
        evidence.push({
          source: mxHost,
          method: "smtpRcpt",
          detail: `MX ${mxHost} rejected mailbox (${probe?.reply ?? "5xx"})`,
          contribution: -0.3,
        });
        status = "unknown";
      } else if (outcome === "policy_blocked") {
        evidence.push({
          source: mxHost,
          method: "smtpPolicyBlocked",
          detail: `SMTP probe blocked by recipient MX policy (${probe?.reply ?? "5.7.1"}); fell back to public-source/MX signals`,
          contribution: 0,
        });
        status = hasDirectPublicSource
          ? "verified"
          : hasInferredPublicSignal
            ? "risky"
            : "unknown";
      } else {
        evidence.push({
          source: mxHost,
          method: "smtpRcpt",
          detail:
            probe?.reply ||
            "SMTP port 25 probe blocked or timed out (common on residential networks)",
          contribution: 0,
        });
        status = hasDirectPublicSource
          ? "verified"
          : hasInferredPublicSignal
            ? "risky"
            : "unknown";
      }
    }

    let total = clamp01(evidence.reduce((acc, e) => acc + e.contribution, 0));
    if (status === "risky") {
      total = Math.min(total, 0.5);
    }
    scoredCandidates.push({
      address,
      status,
      confidenceScore: total,
      evidence,
    });
  }

  scoredCandidates.sort((a, b) => b.confidenceScore - a.confidenceScore);
  const top =
    scoredCandidates.find((c) => c.confidenceScore > 0) ??
    scoredCandidates[0] ??
    null;
  const bestAddress =
    top && top.confidenceScore > 0 ? top.address : null;

  return {
    founderId: target.founderId,
    founderName: target.founderName,
    domain: target.domain,
    bestAddress,
    status: bestAddress ? top!.status : "unknown",
    confidenceScore: bestAddress ? top!.confidenceScore : 0,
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
