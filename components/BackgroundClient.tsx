"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { KNOWN_SECTORS, KNOWN_SKILLS } from "@/config/skills-dictionary";
import { extractPdfTextInBrowser } from "@/lib/browser-pdf";
import { loadProfileFromDb, saveProfileToDb } from "@/lib/db";
import { TemplateProvider } from "@/lib/llm/template-provider";
import { evaluateProfileQuality } from "@/lib/profile-quality";
import type { AppMode } from "@/lib/providers";
import type { StagePreference, UserProfile } from "@/lib/schemas";
import { createEmptyProfile, createSampleProfile } from "@/lib/storage";

const STAGE_OPTIONS: { value: StagePreference; label: string }[] = [
  { value: "any", label: "Any stage" },
  { value: "seed", label: "Seed" },
  { value: "seriesA", label: "Series A" },
  { value: "seriesB", label: "Series B" },
];

function splitCommaList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function BackgroundClient({ appMode }: { appMode: AppMode }) {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile>(createEmptyProfile);
  const [skillsInput, setSkillsInput] = useState("");
  const [interestsInput, setInterestsInput] = useState("");
  const [rawCvText, setRawCvText] = useState("");
  const [extractedPreview, setExtractedPreview] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [cvTab, setCvTab] = useState<"pdf" | "text">("pdf");
  const [providerMode, setProviderMode] = useState<"ollama" | "template">(
    appMode === "full" ? "ollama" : "template"
  );
  const [isParsing, setIsParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadProfileFromDb()
      .then((existing) => {
        if (existing) {
          const isDivider = (val: string) => /^[\s\-_=─━~·*|.]{3,}$/.test(val.trim());
          const cleanedActivities = (existing.activities ?? []).filter(
            (a) => !isDivider(a.title)
          );
          setProfile({
            ...existing,
            projects: existing.projects ?? [],
            activities: cleanedActivities,
          });
          setSkillsInput(existing.skills.join(", "));
          setInterestsInput(existing.interests.join(", "));
        }
      })
      .catch(() => {
        setError(
          "Browser storage is unavailable. Profile edits can be exported as JSON but will not auto-save."
        );
      });
  }, []);

  const parsedSkills = useMemo(() => splitCommaList(skillsInput), [skillsInput]);

  const quality = useMemo(
    () => evaluateProfileQuality(profile, parsedSkills),
    [profile, parsedSkills]
  );

  function applyExtracted(partial: Partial<UserProfile>, label: string) {
    setProfile((prev) => {
      const next: UserProfile = {
        ...prev,
        name: partial.name || prev.name,
        email: partial.email || prev.email,
        city: partial.city ?? "",
        cityConfidence: partial.cityConfidence,
        citySourceSnippet: partial.citySourceSnippet,
        education: partial.education?.length
          ? partial.education
          : [{ college: "", degree: "", gradYear: null, startYear: null, endYear: null }],
        skills: partial.skills?.length ? partial.skills : prev.skills,
        interests: partial.interests?.length ? partial.interests : prev.interests,
        targetSectors: partial.targetSectors ?? [],
        roles: partial.roles?.length
          ? partial.roles
          : [{ company: "", title: "", sector: "", years: null, start: null, end: null }],
        projects: partial.projects ?? [],
        activities: partial.activities ?? [],
      };
      setSkillsInput(next.skills.join(", "));
      setInterestsInput(next.interests.join(", "));
      return next;
    });
    setParseMessage(label);
  }

  async function extractFromText(text: string, sourceLabel: string) {
    if (!text.trim()) {
      throw new Error(
        "No selectable text was found in this PDF. Switch to Paste Text."
      );
    }
    setExtractedPreview(text);

    if (appMode === "hosted" || providerMode === "template") {
      const provider = new TemplateProvider();
      const parsed = await provider.extractProfileFromText(text);
      applyExtracted(
        parsed,
        `Extracted ${sourceLabel} client-side in your browser. Review and refine any field below.`
      );
      return;
    }

    const res = await fetch("/api/parse-cv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, provider: providerMode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to extract profile");

    applyExtracted(
      data.profile,
      `Extracted ${sourceLabel} via ${data.providerUsed === "ollama" ? "OllamaProvider" : "deterministic parser"}.`
    );
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setParseMessage(null);
    setIsParsing(true);

    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("PDF exceeds 10 MB limit.");
      }
      const text = await extractPdfTextInBrowser(file);
      await extractFromText(text, `"${file.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF extraction failed");
    } finally {
      setIsParsing(false);
      e.target.value = "";
    }
  }

  async function handleTextParse() {
    if (!rawCvText.trim()) return;
    setError(null);
    setParseMessage(null);
    setIsParsing(true);
    try {
      await extractFromText(rawCvText, "pasted resume");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Text parsing failed");
    } finally {
      setIsParsing(false);
    }
  }

  function handleLoadQuickDemo() {
    const demo = createSampleProfile();
    setProfile(demo);
    setSkillsInput(demo.skills.join(", "));
    setInterestsInput(demo.interests.join(", "));
    setParseMessage("Populated candidate fields for quick exploration.");
    setError(null);
  }

  function addQuickSkill(skill: string) {
    if (parsedSkills.some((s) => s.toLowerCase() === skill.toLowerCase())) return;
    const next = [...parsedSkills, skill];
    setSkillsInput(next.join(", "));
  }

  function toggleSector(sector: string) {
    setProfile((prev) => {
      const exists = prev.targetSectors.includes(sector);
      return {
        ...prev,
        targetSectors: exists
          ? prev.targetSectors.filter((s) => s !== sector)
          : [...prev.targetSectors, sector],
      };
    });
  }

  function toggleStage(stage: StagePreference) {
    setProfile((prev) => {
      if (stage === "any") return { ...prev, stagePreference: ["any"] };
      const withoutAny = prev.stagePreference.filter((s) => s !== "any");
      const exists = withoutAny.includes(stage);
      const next = exists
        ? withoutAny.filter((s) => s !== stage)
        : [...withoutAny, stage];
      return { ...prev, stagePreference: next.length ? next : ["any"] };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleaned: UserProfile = {
      ...profile,
      skills: splitCommaList(skillsInput),
      interests: splitCommaList(interestsInput),
      education: profile.education.filter(
        (ed) => ed.college.trim() || ed.degree.trim()
      ),
      roles: profile.roles.filter((r) => r.company.trim() || r.title.trim()),
      projects: (profile.projects ?? []).filter(
        (p) => p.name.trim() || p.description.trim() || p.stack.length > 0
      ),
      activities: (profile.activities ?? []).filter(
        (a) => a.title.trim() || a.organization.trim() || a.description.trim()
      ),
    };

    try {
      await saveProfileToDb(cleaned);
      setProfile(cleaned);
      router.push("/matches");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Please enter at least your name before continuing."
      );
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/70 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow text-emerald-800">Step 01 • Candidate Profile</p>
          <h1 className="font-display mt-2 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
            Configure your outreach profile
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
            Upload your CV PDF locally in your browser or enter your background
            directly. Every founder score and cold email claim maps exclusively
            to these verified facts.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadQuickDemo}
          className="self-start rounded-xl border border-white/90 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md transition-all hover:bg-white hover:text-slate-950"
        >
          Autofill Demo Profile
        </button>
      </div>

      {parseMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-950 backdrop-blur-md"
        >
          {parseMessage}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-900 backdrop-blur-md"
        >
          {error}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Structured Dossier Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="surface-card order-last min-w-0 space-y-6 p-5 sm:p-7 lg:order-first lg:col-span-8"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              Identity &amp; Location
            </h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="profile-name" className="eyebrow block text-slate-500">
                  Full Name *
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  placeholder="Riya Sharma"
                  className="mt-1.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="profile-email" className="eyebrow block text-slate-500">
                  Email
                </label>
                <input
                  id="profile-email"
                  type="email"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  placeholder="riya@domain.com"
                  className="mt-1.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="profile-city" className="eyebrow block text-slate-500">
                  City
                </label>
                <div className="group relative mt-1.5">
                  <input
                    id="profile-city"
                    type="text"
                    value={profile.city}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        city: e.target.value,
                        cityConfidence: "high",
                      })
                    }
                    placeholder="Bengaluru"
                    className={`w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none ${
                      profile.cityConfidence === "low" || !profile.city.trim()
                        ? "border-amber-400/90 bg-amber-50/60"
                        : "border-slate-200/90 bg-white/75"
                    }`}
                  />
                  {profile.citySourceSnippet && (
                    <div className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1.5 w-64 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-2.5 text-[11px] leading-snug text-slate-700 opacity-0 shadow-xl backdrop-blur-xl transition-all group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                      <span className="eyebrow block text-[9px] text-slate-400">
                        CV Source
                      </span>
                      <span className="mt-0.5 block">{profile.citySourceSnippet}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Education */}
          <div className="border-t border-slate-200/70 pt-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">
                Education
              </h2>
              <button
                type="button"
                onClick={() =>
                  setProfile({
                    ...profile,
                    education: [
                      ...profile.education,
                      { college: "", degree: "", gradYear: null },
                    ],
                  })
                }
                className="font-mono-meta text-xs font-medium text-emerald-800 hover:underline"
              >
                + Add institution
              </button>
            </div>
            {profile.education.every(
              (ed) => !ed.college.trim() && !ed.degree.trim() && ed.gradYear === null
            ) && (
              <p className="mt-1.5 text-xs text-slate-500">
                No education added yet — upload your CV or enter your school, degree, and graduation year below.
              </p>
            )}
            <div className="mt-3 space-y-2.5">
              {(profile.education.length
                ? profile.education
                : [{ college: "", degree: "", gradYear: null }]
              ).map((ed, idx) => {
                const edLow =
                  ed.confidence === "low" || !ed.college.trim() || !ed.degree.trim();
                return (
                  <div key={idx} className="group relative flex items-center gap-2">
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={ed.college}
                        onChange={(e) => {
                          const next = [...profile.education];
                          next[idx] = {
                            ...ed,
                            college: e.target.value,
                            confidence: e.target.value.trim() ? "high" : "low",
                          };
                          setProfile({ ...profile, education: next });
                        }}
                        placeholder="Institution (e.g. IIT Bombay)"
                        className={`rounded-xl border px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                          !ed.college.trim() || ed.confidence === "low"
                            ? "border-amber-400/90 bg-amber-50/60"
                            : "border-slate-200/90 bg-white/75"
                        }`}
                      />
                      <input
                        type="text"
                        value={ed.degree}
                        onChange={(e) => {
                          const next = [...profile.education];
                          next[idx] = { ...ed, degree: e.target.value };
                          setProfile({ ...profile, education: next });
                        }}
                        placeholder="Degree (e.g. B.Tech CS)"
                        className={`rounded-xl border px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                          !ed.degree.trim()
                            ? "border-amber-400/90 bg-amber-50/60"
                            : "border-slate-200/90 bg-white/75"
                        }`}
                      />
                      <input
                        type="number"
                        value={ed.gradYear ?? ""}
                        onChange={(e) => {
                          const next = [...profile.education];
                          next[idx] = {
                            ...ed,
                            gradYear: e.target.value ? Number(e.target.value) : null,
                          };
                          setProfile({ ...profile, education: next });
                        }}
                        placeholder="Grad Year"
                        className={`rounded-xl border px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                          ed.gradYear === null && edLow
                            ? "border-amber-400/90 bg-amber-50/60"
                            : "border-slate-200/90 bg-white/75"
                        }`}
                      />
                    </div>
                    {ed.sourceSnippet && (
                      <div className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1.5 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-2.5 text-[11px] leading-snug text-slate-700 opacity-0 shadow-xl backdrop-blur-xl transition-all group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 sm:max-w-md">
                        <span className="eyebrow block text-[9px] text-slate-400">
                          CV Source {edLow ? "• Review required" : "• Verified"}
                        </span>
                        <span className="mt-0.5 block">{ed.sourceSnippet}</span>
                      </div>
                    )}
                    {profile.education.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setProfile({
                            ...profile,
                            education: profile.education.filter((_, i) => i !== idx),
                          })
                        }
                        aria-label="Remove education row"
                        className="rounded-lg px-2 py-1.5 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Experience */}
          <div className="border-t border-slate-200/70 pt-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">
                Work Experience
              </h2>
              <button
                type="button"
                onClick={() =>
                  setProfile({
                    ...profile,
                    roles: [
                      ...profile.roles,
                      {
                        company: "",
                        title: "",
                        sector: "",
                        years: null,
                        start: null,
                        end: null,
                      },
                    ],
                  })
                }
                className="font-mono-meta text-xs font-medium text-emerald-800 hover:underline"
              >
                + Add role
              </button>
            </div>
            {profile.roles.every(
              (r) => !r.company.trim() && !r.title.trim() && r.years === null
            ) && (
              <p className="mt-1.5 text-xs text-slate-500">
                No experience listed yet — add internships or full-time roles below, or leave blank if you&apos;re a student / recent graduate.
              </p>
            )}
            <div className="mt-3 space-y-2.5">
              {(profile.roles.length
                ? profile.roles
                : [
                    {
                      company: "",
                      title: "",
                      sector: "",
                      years: null,
                      start: null,
                      end: null,
                    },
                  ]
              ).map((role, idx) => {
                const roleLow = role.confidence === "low" || !role.company.trim();
                const updateRole = (patch: Partial<UserProfile["roles"][number]>) => {
                  const base = profile.roles.length
                    ? [...profile.roles]
                    : [
                        {
                          company: "",
                          title: "",
                          sector: "",
                          years: null,
                          start: null,
                          end: null,
                        },
                      ];
                  base[idx] = { ...base[idx], ...patch };
                  setProfile({ ...profile, roles: base });
                };
                return (
                  <div
                    key={idx}
                    className="group relative rounded-xl border border-slate-200/70 bg-white/45 p-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        <input
                          type="text"
                          value={role.company}
                          onChange={(e) =>
                            updateRole({
                              company: e.target.value,
                              confidence: e.target.value.trim() ? "high" : "low",
                            })
                          }
                          placeholder="Company"
                          className={`rounded-xl border px-3 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                            roleLow
                              ? "border-amber-400/90 bg-amber-50/60"
                              : "border-slate-200/90 bg-white/75"
                          }`}
                        />
                        <input
                          type="text"
                          value={role.title}
                          onChange={(e) => updateRole({ title: e.target.value })}
                          placeholder="Role / Title"
                          className={`rounded-xl border px-3 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                            !role.title.trim()
                              ? "border-amber-400/90 bg-amber-50/60"
                              : "border-slate-200/90 bg-white/75"
                          }`}
                        />
                        <input
                          type="text"
                          value={role.sector}
                          onChange={(e) => updateRole({ sector: e.target.value })}
                          placeholder="Sector"
                          className="rounded-xl border border-slate-200/90 bg-white/75 px-3 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none"
                        />
                        <input
                          type="number"
                          step="0.1"
                          value={role.years ?? ""}
                          onChange={(e) =>
                            updateRole({
                              years: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          placeholder="Years"
                          className={`rounded-xl border px-3 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none ${
                            role.years === null
                              ? "border-amber-400/90 bg-amber-50/60"
                              : "border-slate-200/90 bg-white/75"
                          }`}
                        />
                      </div>
                      {profile.roles.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setProfile({
                              ...profile,
                              roles: profile.roles.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remove role row"
                          className="rounded-lg px-2 py-1.5 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={role.start ?? ""}
                        onChange={(e) =>
                          updateRole({ start: e.target.value || null })
                        }
                        placeholder="Start (e.g. Feb 2026)"
                        className="rounded-xl border border-slate-200/80 bg-white/65 px-3 py-1.5 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                      />
                      <input
                        type="text"
                        value={role.end ?? ""}
                        onChange={(e) =>
                          updateRole({ end: e.target.value || null })
                        }
                        placeholder="End (e.g. Mar 2026 or Present)"
                        className="rounded-xl border border-slate-200/80 bg-white/65 px-3 py-1.5 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                      />
                    </div>
                    {role.sourceSnippet && (
                      <div className="pointer-events-none invisible absolute left-0 top-full z-20 mt-1.5 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-2.5 text-[11px] leading-snug text-slate-700 opacity-0 shadow-xl backdrop-blur-xl transition-all group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 sm:max-w-md">
                        <span className="eyebrow block text-[9px] text-slate-400">
                          CV Source {role.start ? `• ${role.start} – ${role.end ?? ""}` : ""}
                        </span>
                        <span className="mt-0.5 block">{role.sourceSnippet}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Projects (Editable, kept separate from Work & Education) */}
          <div className="border-t border-slate-200/70 pt-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">
                Projects ({profile.projects?.length ?? 0})
              </h2>
              <button
                type="button"
                onClick={() =>
                  setProfile({
                    ...profile,
                    projects: [
                      ...(profile.projects ?? []),
                      { name: "", stack: [], description: "", url: "" },
                    ],
                  })
                }
                className="font-mono-meta text-xs font-medium text-emerald-800 hover:underline"
              >
                + Add project
              </button>
            </div>
            {(profile.projects?.length ?? 0) === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No projects listed yet. Click &ldquo;+ Add project&rdquo; or parse your CV.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {(profile.projects ?? []).map((proj, idx) => {
                  const updateProj = (
                    patch: Partial<NonNullable<UserProfile["projects"]>[number]>
                  ) => {
                    const next = [...(profile.projects ?? [])];
                    next[idx] = { ...next[idx], ...patch };
                    setProfile({ ...profile, projects: next });
                  };
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200/80 bg-white/55 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={proj.name}
                            onChange={(e) => updateProj({ name: e.target.value })}
                            placeholder="Project Name"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-sm font-medium focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                          <input
                            type="text"
                            value={proj.stack.join(", ")}
                            onChange={(e) =>
                              updateProj({ stack: splitCommaList(e.target.value) })
                            }
                            placeholder="Stack (comma-separated)"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                          <input
                            type="text"
                            value={proj.url}
                            onChange={(e) => updateProj({ url: e.target.value })}
                            placeholder="Repo / Demo URL"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setProfile({
                              ...profile,
                              projects: (profile.projects ?? []).filter(
                                (_, i) => i !== idx
                              ),
                            })
                          }
                          aria-label="Remove project"
                          className="rounded-lg px-2 py-1.5 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          ×
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={proj.description}
                        onChange={(e) => updateProj({ description: e.target.value })}
                        placeholder="Short summary of what you built"
                        className="mt-2 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 py-1.5 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Leadership & Activities (Editable, kept separate from Work & Education) */}
          <div className="border-t border-slate-200/70 pt-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">
                Leadership &amp; Activities ({profile.activities?.length ?? 0})
              </h2>
              <button
                type="button"
                onClick={() =>
                  setProfile({
                    ...profile,
                    activities: [
                      ...(profile.activities ?? []),
                      { title: "", organization: "", year: null, description: "" },
                    ],
                  })
                }
                className="font-mono-meta text-xs font-medium text-emerald-800 hover:underline"
              >
                + Add activity
              </button>
            </div>
            {(profile.activities?.length ?? 0) === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No activities listed yet. Click &ldquo;+ Add activity&rdquo; or parse your CV.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {(profile.activities ?? []).map((act, idx) => {
                  const updateAct = (
                    patch: Partial<NonNullable<UserProfile["activities"]>[number]>
                  ) => {
                    const next = [...(profile.activities ?? [])];
                    next[idx] = { ...next[idx], ...patch };
                    setProfile({ ...profile, activities: next });
                  };
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200/80 bg-white/55 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={act.title}
                            onChange={(e) => updateAct({ title: e.target.value })}
                            placeholder="Title / Position"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-sm font-medium focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                          <input
                            type="text"
                            value={act.organization}
                            onChange={(e) =>
                              updateAct({ organization: e.target.value })
                            }
                            placeholder="Organization / Event"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                          <input
                            type="number"
                            value={act.year ?? ""}
                            onChange={(e) =>
                              updateAct({
                                year: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="Year"
                            className="rounded-xl border border-slate-200/90 bg-white/80 px-3 py-2 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setProfile({
                              ...profile,
                              activities: (profile.activities ?? []).filter(
                                (_, i) => i !== idx
                              ),
                            })
                          }
                          aria-label="Remove activity"
                          className="rounded-lg px-2 py-1.5 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          ×
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={act.description}
                        onChange={(e) => updateAct({ description: e.target.value })}
                        placeholder="Details / responsibilities"
                        className="mt-2 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 py-1.5 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Skills & Interests */}
          <div className="grid gap-4 border-t border-slate-200/70 pt-5 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-skills" className="eyebrow block text-slate-500">
                Skills (comma-separated)
              </label>
              <input
                id="profile-skills"
                type="text"
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                placeholder="TypeScript, Next.js, Python, PostgreSQL"
                className="mt-1.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
              <div className="mt-2.5">
                <span className="block font-mono-meta text-[10px] uppercase tracking-wider text-slate-400">
                  Suggestions (click to add)
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {KNOWN_SKILLS.slice(0, 8)
                    .filter(
                      (sk) =>
                        !parsedSkills.some(
                          (ps) => ps.toLowerCase() === sk.toLowerCase()
                        )
                    )
                    .slice(0, 6)
                    .map((sk) => (
                      <button
                        key={sk}
                        type="button"
                        onClick={() => addQuickSkill(sk)}
                        className="rounded-full border border-dashed border-slate-300 bg-slate-50/75 px-2.5 py-0.5 font-mono-meta text-[10px] text-slate-600 transition-colors hover:border-emerald-600 hover:bg-emerald-50/70 hover:text-emerald-900"
                      >
                        + {sk}
                      </button>
                    ))}
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="profile-interests" className="eyebrow block text-slate-500">
                Domain Interests (comma-separated)
              </label>
              <input
                id="profile-interests"
                type="text"
                value={interestsInput}
                onChange={(e) => setInterestsInput(e.target.value)}
                placeholder="UPI payments, LLM evals, EV routing"
                className="mt-1.5 w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2 text-sm focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Target Sectors & Stage */}
          <div className="grid gap-6 border-t border-slate-200/70 pt-5 sm:grid-cols-2">
            <div>
              <label className="eyebrow block text-slate-500">
                Target Sectors
              </label>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {KNOWN_SECTORS.map((sector) => {
                  const selected = profile.targetSectors.includes(sector);
                  return (
                    <button
                      key={sector}
                      type="button"
                      onClick={() => toggleSector(sector)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                        selected
                          ? "border-[#0F3D2E] bg-[#0F3D2E] text-white shadow-2xs"
                          : "border-slate-200 bg-white/75 text-slate-600 hover:bg-white"
                      }`}
                    >
                      {sector}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="eyebrow block text-slate-500">
                Stage Preference
              </label>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {STAGE_OPTIONS.map((opt) => {
                  const selected = profile.stagePreference.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleStage(opt.value)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                        selected
                          ? "border-[#0F3D2E] bg-[#0F3D2E] text-white shadow-2xs"
                          : "border-slate-200 bg-white/75 text-slate-600 hover:bg-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-5">
            <span className="font-mono-meta text-xs text-slate-500">
              Persisted privately in IndexedDB
            </span>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-[#0F3D2E] to-[#14533F] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:shadow-md"
            >
              Save &amp; Rank Founders →
            </button>
          </div>
        </form>

        {/* Right: Sticky CV Extractor + Quality Meter */}
        <aside className="order-first min-w-0 space-y-6 lg:order-last lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
          <section className="surface-card p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">
                CV Auto-Extract
              </h2>
              <div className="flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCvTab("pdf")}
                  className={`rounded-md px-2.5 py-1 font-medium transition-all ${
                    cvTab === "pdf"
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500"
                  }`}
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => setCvTab("text")}
                  className={`rounded-md px-2.5 py-1 font-medium transition-all ${
                    cvTab === "text"
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500"
                  }`}
                >
                  Paste Text
                </button>
              </div>
            </div>

            {appMode === "full" && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2 text-xs">
                <span className="text-slate-600">Parser engine</span>
                <div className="flex gap-1">
                  {(["ollama", "template"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setProviderMode(m)}
                      className={`rounded-md px-2 py-0.5 font-mono-meta text-[11px] ${
                        providerMode === m
                          ? "bg-[#0F3D2E] text-white"
                          : "text-slate-500"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {cvTab === "pdf" ? (
              <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-9 text-center transition-all hover:border-emerald-600 hover:bg-white/90">
                <span className="text-sm font-semibold text-slate-900">
                  {isParsing ? "Extracting PDF..." : "Drop or select CV PDF"}
                </span>
                <span className="mt-1.5 text-xs text-slate-500">
                  Your PDF is read in your browser • Client-side extraction (AI server parse never stored)
                </span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => void handlePdfUpload(e)}
                  disabled={isParsing}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="mt-4 space-y-2.5">
                <label htmlFor="cv-paste-textarea" className="sr-only">
                  Paste resume text
                </label>
                <textarea
                  id="cv-paste-textarea"
                  rows={5}
                  value={rawCvText}
                  onChange={(e) => setRawCvText(e.target.value)}
                  placeholder="Paste resume text here..."
                  className="w-full rounded-xl border border-slate-200 bg-white/75 px-3 py-2 text-xs focus:border-emerald-700 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleTextParse()}
                  disabled={isParsing || !rawCvText.trim()}
                  className="w-full rounded-xl bg-[#0F3D2E] py-2 text-xs font-semibold text-white hover:bg-[#14533F] disabled:opacity-45"
                >
                  {isParsing ? "Parsing..." : "Extract Fields"}
                </button>
              </div>
            )}

            {extractedPreview && (
              <div className="mt-4 border-t border-slate-200/70 pt-3">
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="font-mono-meta text-[11px] font-medium text-emerald-800 hover:underline"
                >
                  {showPreview ? "Hide extracted text ▲" : "Inspect extracted text ▼"}
                </button>
                {showPreview && (
                  <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white/80 p-2.5 font-mono-meta text-[10px] leading-relaxed whitespace-pre-wrap text-slate-600">
                    {extractedPreview}
                  </pre>
                )}
              </div>
            )}
          </section>

          <section className="surface-card p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-950">
                  Quality Score
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {quality.totalLowConfidence === 0
                    ? "All fields grounded & verified"
                    : `${quality.totalLowConfidence} low-confidence or missing field(s)`}
                </p>
              </div>
              <span
                className={`font-mono-meta text-sm font-bold ${
                  quality.totalLowConfidence === 0
                    ? "text-emerald-800"
                    : "text-amber-700"
                }`}
              >
                {quality.pct}%
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  quality.totalLowConfidence === 0
                    ? "bg-gradient-to-r from-[#0F3D2E] to-[#10B981]"
                    : "bg-gradient-to-r from-amber-500 to-emerald-600"
                }`}
                style={{ width: `${quality.pct}%` }}
              />
            </div>
            <ul className="mt-4 space-y-2 text-xs">
              {quality.sections.map((s) => (
                <li
                  key={s.label}
                  className="flex items-center justify-between text-slate-600"
                >
                  <span>{s.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono-meta text-[10px] font-semibold ${
                      s.status === "READY"
                        ? "bg-emerald-500/10 text-emerald-800"
                        : "bg-amber-500/15 text-amber-900"
                    }`}
                  >
                    {s.status === "READY"
                      ? "READY"
                      : `REVIEW (${s.lowConfidenceCount})`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
