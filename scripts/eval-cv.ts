import fs from "node:fs";
import path from "node:path";
import { parseCvTextDeterministic } from "../lib/cv-parser";

interface ExpectedFixture {
  name?: string;
  email?: string;
  city?: string;
  education?: {
    college: string;
    degree: string;
    startYear?: number | null;
    endYear?: number | null;
    gradYear?: number | null;
  }[];
  roles?: {
    company: string;
    title: string;
    sector?: string;
    start?: string | null;
    end?: string | null;
    years?: number | null;
  }[];
  projects?: string[];
  activities?: { title: string; organization: string; year?: number | null }[];
  skills?: string[];
}

interface MetricBucket {
  tp: number;
  fp: number;
  fn: number;
}

function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function scoreSet(
  predicted: string[],
  expected: string[],
  bucket: MetricBucket,
  matchMode: "exact" | "contains" = "exact"
) {
  const predClean = predicted.map(norm).filter(Boolean);
  const expClean = expected.map(norm).filter(Boolean);
  const matchedExp = new Set<number>();

  for (const p of predClean) {
    const idx = expClean.findIndex((e, i) => {
      if (matchedExp.has(i)) return false;
      return matchMode === "contains" ? p.includes(e) || e.includes(p) : p === e;
    });
    if (idx >= 0) {
      matchedExp.add(idx);
      bucket.tp++;
    } else {
      bucket.fp++;
    }
  }
  bucket.fn += expClean.length - matchedExp.size;
}

function calcMetrics(b: MetricBucket) {
  const prec = b.tp + b.fp === 0 ? (b.fn === 0 ? 1 : 0) : b.tp / (b.tp + b.fp);
  const rec = b.tp + b.fn === 0 ? 1 : b.tp / (b.tp + b.fn);
  const f1 = prec + rec === 0 ? 0 : (2 * prec * rec) / (prec + rec);
  return {
    tp: b.tp,
    fp: b.fp,
    fn: b.fn,
    precision: Math.round(prec * 100),
    recall: Math.round(rec * 100),
    f1: Math.round(f1 * 100),
  };
}

export function evaluateFixtures() {
  const cvsDir = path.resolve("fixtures/cvs");
  const expectedDir = path.resolve("fixtures/expected");

  const files = fs
    .readdirSync(cvsDir)
    .filter((f) => f.endsWith(".txt"))
    .sort();

  const buckets: Record<string, MetricBucket> = {
    identity: { tp: 0, fp: 0, fn: 0 },
    education: { tp: 0, fp: 0, fn: 0 },
    experience: { tp: 0, fp: 0, fn: 0 },
    projects: { tp: 0, fp: 0, fn: 0 },
    activities: { tp: 0, fp: 0, fn: 0 },
    skills: { tp: 0, fp: 0, fn: 0 },
  };

  for (const file of files) {
    const slug = file.replace(/\.txt$/, "");
    const expPath = path.join(expectedDir, `${slug}.json`);
    if (!fs.existsSync(expPath)) continue;

    const rawText = fs.readFileSync(path.join(cvsDir, file), "utf8");
    const expected = JSON.parse(
      fs.readFileSync(expPath, "utf8")
    ) as ExpectedFixture;

    const parsed = parseCvTextDeterministic(rawText) as Record<string, unknown>;

    // 1. Identity fields
    for (const key of ["name", "email", "city"] as const) {
      const pVal = norm(String(parsed[key] ?? ""));
      const eVal = norm(expected[key]);
      if (eVal) {
        if (pVal === eVal) buckets.identity.tp++;
        else {
          if (pVal) buckets.identity.fp++;
          buckets.identity.fn++;
        }
      }
    }

    // 2. Education fields (college, degree, gradYear per entry)
    const predEd = ((parsed.education as Array<Record<string, unknown>>) ?? []).filter(
      (e) => Boolean(e.college || e.degree || e.gradYear)
    );
    const expEd = expected.education ?? [];
    scoreSet(
      predEd.map((e) => String(e.college ?? "")),
      expEd.map((e) => e.college),
      buckets.education
    );
    scoreSet(
      predEd.map((e) => String(e.degree ?? "")),
      expEd.map((e) => e.degree),
      buckets.education,
      "contains"
    );
    scoreSet(
      predEd.map((e) => (e.gradYear != null ? String(e.gradYear) : "")),
      expEd.map((e) => (e.gradYear != null ? String(e.gradYear) : "")),
      buckets.education
    );

    // 3. Experience fields (company, title, sector, years)
    const predRoles = ((parsed.roles as Array<Record<string, unknown>>) ?? []).filter(
      (r) => Boolean(r.company || r.title)
    );
    const expRoles = expected.roles ?? [];
    scoreSet(
      predRoles.map((r) => String(r.company ?? "")),
      expRoles.map((r) => r.company),
      buckets.experience
    );
    scoreSet(
      predRoles.map((r) => String(r.title ?? "")),
      expRoles.map((r) => r.title),
      buckets.experience,
      "contains"
    );
    scoreSet(
      predRoles.map((r) => String(r.sector ?? "")),
      expRoles.map((r) => r.sector ?? ""),
      buckets.experience
    );
    scoreSet(
      predRoles.map((r) => (r.years != null ? String(r.years) : "")),
      expRoles.map((r) => (r.years != null ? String(r.years) : "")),
      buckets.experience
    );

    // 4. Projects
    const predProjects = ((parsed.projects as Array<{ name?: string } | string>) ?? []).map(
      (p) => (typeof p === "string" ? p : String(p.name ?? ""))
    );
    scoreSet(predProjects, expected.projects ?? [], buckets.projects, "contains");

    // 5. Activities
    const predActs = ((parsed.activities as Array<{ title?: string; organization?: string }>) ?? []).map(
      (a) => `${a.title ?? ""} ${a.organization ?? ""}`.trim()
    );
    const expActs = (expected.activities ?? []).map(
      (a) => `${a.title} ${a.organization}`.trim()
    );
    scoreSet(predActs, expActs, buckets.activities, "contains");

    // 6. Skills (recall + clean check on expected skill set)
    const predSkills = ((parsed.skills as string[]) ?? []).map(norm);
    const expSkills = expected.skills ?? [];
    for (const sk of expSkills) {
      const skNorm = norm(sk);
      if (predSkills.some((p) => p === skNorm || p.includes(skNorm))) {
        buckets.skills.tp++;
      } else {
        buckets.skills.fn++;
      }
    }
  }

  const total: MetricBucket = { tp: 0, fp: 0, fn: 0 };
  const summary: Record<string, ReturnType<typeof calcMetrics>> = {};
  for (const [k, b] of Object.entries(buckets)) {
    summary[k] = calcMetrics(b);
    total.tp += b.tp;
    total.fp += b.fp;
    total.fn += b.fn;
  }
  summary.overall = calcMetrics(total);
  return summary;
}

if (require.main === module) {
  const results = evaluateFixtures();
  console.table(results);
}
