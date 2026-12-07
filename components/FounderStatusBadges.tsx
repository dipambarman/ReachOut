"use client";

import { formatMissingFieldLabel } from "@/lib/format";
import type { Founder } from "@/lib/schemas";

export function UnverifiedTitleBadge({
  show,
}: {
  show: boolean;
}) {
  if (!show) return null;
  return (
    <span
      tabIndex={0}
      aria-label="Unverified title: defaulted to Co-founder because the startup has multiple founders and sources did not state a specific role."
      className="group relative ml-1.5 inline-flex cursor-help items-center rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono-meta text-[10px] font-medium text-amber-900"
    >
      unverified title
      <span className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-64 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-2.5 text-[11px] font-normal leading-snug text-slate-700 opacity-0 shadow-xl backdrop-blur-xl transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
        Specific role wasn&apos;t listed in cited sources; defaulted to
        Co-founder for multi-founder team. Never quoted as a verified claim in
        outreach emails.
      </span>
    </span>
  );
}

export function IncompleteProfileBadge({
  founder,
}: {
  founder: Pick<Founder, "profileCompleteness" | "missingFields">;
}) {
  if (founder.profileCompleteness !== "partial") return null;
  const labels = founder.missingFields.map(formatMissingFieldLabel);

  return (
    <span
      tabIndex={0}
      className="group relative inline-flex cursor-help items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 font-mono-meta text-[10px] font-semibold text-amber-900"
    >
      Incomplete profile
      {labels.length > 0 && (
        <span className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-64 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white/95 p-3 text-left text-[11px] font-normal leading-snug text-slate-700 opacity-0 shadow-xl backdrop-blur-xl transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
          <span className="eyebrow block text-[10px] text-amber-900">
            Missing fields (excluded from claims)
          </span>
          <span className="mt-1 block text-slate-700">{labels.join(", ")}</span>
        </span>
      )}
    </span>
  );
}
