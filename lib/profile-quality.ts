import type { UserProfile } from "@/lib/schemas";

export interface SectionQuality {
  label: string;
  complete: boolean;
  confidenceHigh: boolean;
  lowConfidenceCount: number;
  status: "READY" | "REVIEW";
}

export interface ProfileQualityReport {
  sections: SectionQuality[];
  totalLowConfidence: number;
  readyCount: number;
  pct: number;
}

export function evaluateProfileQuality(
  profile: UserProfile,
  skills: string[]
): ProfileQualityReport {
  // 1. Name & City
  const nameOk = Boolean(profile.name.trim());
  const cityOk = Boolean(profile.city.trim());
  const cityHigh = cityOk && profile.cityConfidence !== "low";
  const identityLow = (nameOk ? 0 : 1) + (cityHigh ? 0 : 1);

  // 2. Education
  const filledEd = profile.education.filter(
    (e) => e.college.trim() || e.degree.trim() || e.gradYear !== null
  );
  let edLow = 0;
  if (filledEd.length === 0) {
    edLow = 1;
  } else {
    for (const e of filledEd) {
      if (!e.college.trim()) edLow++;
      if (!e.degree.trim()) edLow++;
      if (e.gradYear === null) edLow++;
      if (e.confidence === "low" && e.college.trim()) edLow++;
    }
  }
  const edComplete =
    filledEd.length > 0 &&
    filledEd.every((e) => Boolean(e.college.trim() && e.degree.trim()));

  // 3. Experience
  const filledRoles = profile.roles.filter(
    (r) => r.company.trim() || r.title.trim() || r.years !== null
  );
  let roleLow = 0;
  if (filledRoles.length === 0) {
    roleLow = 1;
  } else {
    for (const r of filledRoles) {
      if (!r.company.trim()) roleLow++;
      if (!r.title.trim()) roleLow++;
      if (r.years === null) roleLow++;
      if (r.confidence === "low" && r.company.trim()) roleLow++;
    }
  }
  const rolesComplete =
    filledRoles.length > 0 &&
    filledRoles.every((r) => Boolean(r.company.trim() && r.title.trim()));

  // 4. Skills
  const skillsComplete = skills.length > 0;
  const skillsLow = skills.length === 0 ? 1 : 0;

  // 5. Target Sectors
  const sectorsComplete = profile.targetSectors.length > 0;
  const sectorsLow = sectorsComplete ? 0 : 1;

  const sections: SectionQuality[] = [
    {
      label: "Name & city",
      complete: nameOk && cityOk,
      confidenceHigh: identityLow === 0,
      lowConfidenceCount: identityLow,
      status: nameOk && cityOk && identityLow === 0 ? "READY" : "REVIEW",
    },
    {
      label: "Education",
      complete: edComplete,
      confidenceHigh: edLow === 0,
      lowConfidenceCount: edLow,
      status: edComplete && edLow === 0 ? "READY" : "REVIEW",
    },
    {
      label: "Experience",
      complete: rolesComplete,
      confidenceHigh: roleLow === 0,
      lowConfidenceCount: roleLow,
      status: rolesComplete && roleLow === 0 ? "READY" : "REVIEW",
    },
    {
      label: "Skills",
      complete: skillsComplete,
      confidenceHigh: skillsLow === 0,
      lowConfidenceCount: skillsLow,
      status: skillsComplete && skillsLow === 0 ? "READY" : "REVIEW",
    },
    {
      label: "Target sectors",
      complete: sectorsComplete,
      confidenceHigh: sectorsLow === 0,
      lowConfidenceCount: sectorsLow,
      status: sectorsComplete && sectorsLow === 0 ? "READY" : "REVIEW",
    },
  ];

  const readyCount = sections.filter((s) => s.status === "READY").length;
  const totalLowConfidence = sections.reduce(
    (sum, s) => sum + s.lowConfidenceCount,
    0
  );

  return {
    sections,
    totalLowConfidence,
    readyCount,
    pct: Math.round((readyCount / sections.length) * 100),
  };
}
