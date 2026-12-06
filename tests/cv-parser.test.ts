import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseCvTextDeterministic,
  parseCvWithDiagnostics,
  parseDateRange,
} from "@/lib/cv-parser";
import { evaluateProfileQuality } from "@/lib/profile-quality";
import type { UserProfile } from "@/lib/schemas";

describe("section-aware CV parser", () => {
  it("does NOT misclassify third-party APIs in Projects as past employment", () => {
    const resume = [
      "Ankit Verma",
      "ankit@example.com | Pune",
      "Education",
      "IIT Bombay, B.Tech Computer Science, 2024",
      "Projects",
      "- Built a SaaS billing clone integrated with Razorpay and Stripe webhooks using TypeScript and Next.js.",
      "Technical Skills: TypeScript, Next.js, PostgreSQL",
    ].join("\n");

    const parsed = parseCvTextDeterministic(resume);

    expect(parsed.name).toBe("Ankit Verma");
    expect(parsed.city).toBe("Pune"); // Not "Mumbai" from IIT Bombay
    expect(parsed.education?.[0]?.college).toBe("IIT Bombay");
    expect(parsed.roles?.every((r) => r.company === "")).toBe(true);
    expect(parsed.skills).toContain("TypeScript");
    expect(parsed.skills).toContain("Next.js");
    expect(parsed.skills).toContain("PostgreSQL");
  });

  it("extracts single-line Experience with title, company, and years", () => {
    const resume = [
      "Priya Nair",
      "Location: Bengaluru",
      "Experience",
      "Backend Engineer at Postman (2022 - 2024)",
      "- Scaled API gateway telemetry in Go and PostgreSQL.",
      "Education",
      "BITS Pilani, B.E. CS, 2022",
    ].join("\n");

    const parsed = parseCvTextDeterministic(resume);
    expect(parsed.city).toBe("Bengaluru");
    expect(parsed.roles?.[0]?.company).toBe("Postman");
    expect(parsed.roles?.[0]?.title).toMatch(/Backend Engineer/i);
    expect(parsed.roles?.[0]?.years).toBe(2);
  });

  it("extracts two-line Experience blocks and custom companies + universities", () => {
    const resume = [
      "Dipam Barman | dipam@example.com | +91 9876543210",
      "Kolkata, India",
      "WORK EXPERIENCE",
      "Acme Robotics Labs (May 2024 - May 2025)",
      "Software Engineering Intern",
      "- Built real-time WebSocket dashboards in React and TypeScript.",
      "EDUCATION",
      "National Institute of Technology Durgapur",
      "B.Tech in Computer Science, 2025",
      "SKILLS",
      "Languages: TypeScript, Python, C++",
    ].join("\n");

    const parsed = parseCvTextDeterministic(resume);
    expect(parsed.name).toBe("Dipam Barman");
    expect(parsed.city).toBe("Kolkata");
    expect(parsed.roles?.[0]?.company).toBe("Acme Robotics Labs");
    expect(parsed.roles?.[0]?.title).toBe("Software Engineering Intern");
    expect(parsed.roles?.[0]?.years).toBe(1);
    expect(parsed.roles?.[0]?.confidence).toBe("low");
    expect(parsed.education?.[0]?.college).toBe("NIT Durgapur");
    expect(parsed.education?.[0]?.degree).toBe("B.Tech in Computer Science");
    expect(parsed.education?.[0]?.confidence).toBe("high");
    expect(parsed.education?.[0]?.gradYear).toBe(2025);
    expect(parsed.skills).toContain("TypeScript");
    expect(parsed.skills).toContain("Python");
  });

  it("parses Dipam Barman CV fixture with zero leaked projects/leadership in Education or Experience", () => {
    const cvText = fs.readFileSync(
      path.resolve("fixtures/cvs/dipam-barman.txt"),
      "utf8"
    );
    const diag = parseCvWithDiagnostics(cvText);
    const p = diag.profile;

    expect(p.name).toBe("DIPAM BARMAN");
    expect(p.email).toBe("dipambarman3@gmail.com");
    expect(p.city).toBe("Guwahati");

    // Education: only GUIST + B.Tech, Information Technology (no "B.Tech" or "Student Coordinator")
    expect(p.education).toHaveLength(1);
    expect(p.education?.[0]).toMatchObject({
      college: "Gauhati University Institute of Science & Technology",
      degree: "B.Tech, Information Technology",
      gradYear: 2026,
      confidence: "high",
    });

    // Experience: only HDFC Bank (no Razorpay, no DevLoop, no bullet fragments)
    expect(p.roles).toHaveLength(1);
    expect(p.roles?.[0]).toMatchObject({
      company: "HDFC Bank",
      title: "Full Stack Developer Intern",
      sector: "BFSI",
      start: "Feb 2026",
      end: "Mar 2026",
      years: 0.2,
      confidence: "high",
    });

    // Projects and Leadership routed to separate arrays
    expect(p.projects?.map((proj) => proj.name)).toEqual([
      "EventPulse Enterprise",
      "Smart Canteen Management System",
      "DevLoop",
      "Interactive 3D Developer Portfolio",
    ]);
    expect(p.activities).toHaveLength(1);
    expect(p.activities?.[0]).toMatchObject({
      title: "Student Coordinator",
      organization: "HackDays, Gauhati University",
      year: 2025,
    });
  });

  it("leaves institution empty and flags low-confidence when college is unknown", () => {
    const resume = [
      "Rohan Das",
      "Pune, India",
      "EDUCATION",
      "B.Tech Computer Science — Unknown Fictional Tech Academy 2024",
    ].join("\n");
    const parsed = parseCvTextDeterministic(resume);
    expect(parsed.education?.[0]?.college).toBe("");
    expect(parsed.education?.[0]?.degree).toContain("B.Tech");
    expect(parsed.education?.[0]?.confidence).toBe("low");
  });

  it("parses date ranges across month/year, numeric, and year formats", () => {
    expect(parseDateRange("Feb – Mar 2026")?.years).toBe(0.2);
    expect(parseDateRange("06/2024 - 08/2024")).toMatchObject({
      start: "06/2024",
      end: "08/2024",
      years: 0.3,
    });
    expect(parseDateRange("Jan 2024 - Present")?.end).toBe("Present");
  });

  it("shows REVIEW with low-confidence count instead of fake 100% READY", () => {
    const badProfile: UserProfile = {
      id: "u1",
      name: "Dipam",
      email: "d@example.com",
      city: "Bengaluru",
      education: [
        { college: "", degree: "B.Tech", gradYear: 2026, confidence: "low" },
      ],
      skills: ["TypeScript"],
      interests: [],
      targetSectors: ["Fintech"],
      stagePreference: ["any"],
      roles: [
        {
          company: "Unknown Startup",
          title: "Intern",
          sector: "",
          years: null,
          confidence: "low",
        },
      ],
    };
    const report = evaluateProfileQuality(badProfile, badProfile.skills);
    expect(report.totalLowConfidence).toBeGreaterThan(0);
    expect(report.sections.find((s) => s.label === "Education")?.status).toBe("REVIEW");
    expect(report.sections.find((s) => s.label === "Experience")?.status).toBe("REVIEW");
    expect(report.pct).toBeLessThan(100);
  });

  it("ignores PDF horizontal divider rules and keeps unbulleted activity descriptions attached", () => {
    const resume = [
      "Dipam Barman",
      "Guwahati, India",
      "LEADERSHIP & ACTIVITIES",
      "--------------------------------------------------",
      "Student Coordinator — HackDays, Gauhati University 2025",
      "Coordinated onboarding, scheduling and real-time issue resolution for a departmental hackathon with 100+ participants.",
    ].join("\n");

    const parsed = parseCvTextDeterministic(resume);
    expect(parsed.activities).toHaveLength(1);
    expect(parsed.activities?.[0]?.title).toBe("Student Coordinator");
    expect(parsed.activities?.[0]?.description).toContain("Coordinated onboarding");
  });
});
