import { parseCvTextDeterministic } from "@/lib/cv-parser";
import type { OverlapFact, UserProfile } from "@/lib/schemas";
import type {
  EmailDraftInput,
  EmailDraftOutput,
  EmailTone,
  LLMProvider,
} from "@/lib/llm/provider";

const OVERLAP_PRIORITY: Record<OverlapFact["type"], number> = {
  pastCompany: 1,
  college: 2,
  skill: 3,
  sector: 4,
  city: 5,
  stage: 6,
};

export function pickTopOverlaps(overlaps: OverlapFact[], max = 2): OverlapFact[] {
  return [...overlaps]
    .sort((a, b) => OVERLAP_PRIORITY[a.type] - OVERLAP_PRIORITY[b.type])
    .slice(0, max);
}

function overlapSentence(overlap: OverlapFact, startupName: string): string {
  switch (overlap.type) {
    case "pastCompany":
      return `I previously worked at ${overlap.userValue}, similar to your background at ${overlap.founderValue}.`;
    case "college":
      return `We share an academic connection through ${overlap.userValue} and ${overlap.founderValue}.`;
    case "skill":
      return `I build with ${overlap.userValue}, which overlaps with ${startupName}'s stack (${overlap.founderValue}).`;
    case "sector":
      return `I am targeting ${overlap.userValue} startups like ${startupName} (${overlap.founderValue}).`;
    case "city":
      return `I am based in ${overlap.userValue}, where ${startupName} operates.`;
    case "stage":
      return `I am looking to join ${overlap.founderValue}-stage teams such as ${startupName}.`;
  }
}

function openingLine(
  tone: EmailTone,
  founderFirstName: string,
  userName: string,
  userRole: string
): string {
  if (tone === "warm") {
    return `Hi ${founderFirstName}, I hope your week is going well. I'm ${userName}${userRole ? `, ${userRole}` : ""}.`;
  }
  if (tone === "direct") {
    return `Hi ${founderFirstName}, I'm ${userName}${userRole ? ` (${userRole})` : ""}, reaching out about engineering roles at your team.`;
  }
  return `Hi ${founderFirstName}, I'm ${userName}${userRole ? `, ${userRole}` : ""}.`;
}

function closingLine(tone: EmailTone, startupName: string): string {
  if (tone === "warm") {
    return `Would love to share a quick note on how I could contribute to ${startupName} if you're open to a 15-minute chat.`;
  }
  if (tone === "direct") {
    return `If ${startupName} has an opening, I'd welcome a 15-minute call this week.`;
  }
  return `Open to a brief 15-minute chat about contributing to ${startupName}?`;
}

export function enforceWordLimit(text: string, maxWords = 118): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text.trim();
  return words.slice(0, maxWords).join(" ").replace(/[,;:\-]+$/, "") + ".";
}

export class TemplateProvider implements LLMProvider {
  readonly name = "template" as const;

  async extractProfileFromText(text: string): Promise<Partial<UserProfile>> {
    return parseCvTextDeterministic(text);
  }

  async draftOutreachEmail(input: EmailDraftInput): Promise<EmailDraftOutput> {
    const { user, founder, startup, overlaps, tone } = input;
    const founderFirstName = founder.name.replace(/^\[SAMPLE\]\s*/i, "").split(" ")[0] || "there";
    const userName = user.name || "Candidate";
    const primaryRole = user.roles.find((r) => r.company || r.title);
    const userRoleLabel = primaryRole
      ? [primaryRole.title, primaryRole.company ? `at ${primaryRole.company}` : ""]
          .filter(Boolean)
          .join(" ")
      : "";

    const topOverlaps = pickTopOverlaps(overlaps, 2);
    const bodyLines: string[] = [
      openingLine(tone, founderFirstName, userName, userRoleLabel),
    ];

    if (topOverlaps.length > 0) {
      for (const overlap of topOverlaps) {
        bodyLines.push(overlapSentence(overlap, startup.name));
      }
    } else if (user.skills.length > 0) {
      bodyLines.push(
        `My background includes ${user.skills.slice(0, 3).join(", ")}, and I am exploring ${startup.sector} teams.`
      );
    } else {
      bodyLines.push(`I am exploring ${startup.sector} roles and following ${startup.name}.`);
    }

    if (startup.hiringSignal) {
      bodyLines.push(`I noticed ${startup.name}'s note: ${startup.hiringSignal}.`);
    }

    bodyLines.push(closingLine(tone, startup.name));
    bodyLines.push(`Best,\n${userName}`);

    const leadOverlap = topOverlaps[0];
    const subjectA = leadOverlap
      ? `${leadOverlap.userValue} -> ${startup.name}`
      : `Reaching out re: ${startup.name}`;
    const subjectB = `${userName} — ${startup.sector} / ${startup.name}`;

    return {
      subjects: [subjectA.slice(0, 90), subjectB.slice(0, 90)],
      body: enforceWordLimit(bodyLines.join("\n\n"), 118),
      providerUsed: "template",
    };
  }
}
