"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  clearAllDbState,
  exportReachoutStateJson,
  importReachoutStateJson,
} from "@/lib/db";
import type { AppMode } from "@/lib/providers";

const PRIMARY_NAV = [
  { href: "/", label: "Profile" },
  { href: "/matches", label: "Matches" },
  { href: "/tracker", label: "Tracker" },
  { href: "/about", label: "Platform" },
];

const WORKFLOW_STEPS = [
  { step: "1", label: "Profile", match: (p: string) => p === "/" },
  { step: "2", label: "Matches", match: (p: string) => p.startsWith("/matches") },
  { step: "3", label: "Founder", match: (p: string) => p.startsWith("/founders") },
  { step: "4", label: "Compose", match: (p: string) => p.startsWith("/outreach") },
  { step: "5", label: "Tracker", match: (p: string) => p.startsWith("/tracker") },
];

export function NavShell({
  appMode,
  modeLabel,
  children,
}: {
  appMode: AppMode;
  modeLabel: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activeStepIndex = WORKFLOW_STEPS.findIndex((s) => s.match(pathname));

  async function handleClearAll() {
    await clearAllDbState();
    setConfirmReset(false);
    setStatusMessage("Local records purged.");
    setTimeout(() => {
      if (pathname === "/") {
        window.location.reload();
      } else {
        router.push("/");
      }
    }, 450);
  }

  async function handleExport() {
    const json = await exportReachoutStateJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reachout-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage("Exported state JSON.");
    setTimeout(() => setStatusMessage(null), 2500);
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importReachoutStateJson(text);
      setStatusMessage(
        `Imported (${res.outreachCount} outreach, ${res.importedProfile ? "profile included" : "no profile"}). Reloading...`
      );
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? `Import failed: ${err.message}` : "Invalid JSON"
      );
    } finally {
      e.target.value = "";
    }
  }

  return (
    <div className="flex min-h-screen flex-col text-[#0B1220]">
      <header className="sticky top-0 z-30 border-b border-white/70 bg-white/65 backdrop-blur-xl shadow-[0_1px_16px_rgba(15,23,42,0.04)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="group flex items-center gap-3 transition-opacity duration-150 hover:opacity-90"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F3D2E] to-[#10B981] font-mono-meta text-xs font-bold text-white shadow-sm">
              R
            </span>
            <div>
              <span className="block text-lg font-bold leading-none tracking-tight text-[#0B1220]">
                Reachout
              </span>
              <span className="font-mono-meta hidden text-[10px] tracking-widest text-slate-500 sm:block">
                FOUNDER OUTREACH ENGINE
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white/80 p-1 shadow-2xs backdrop-blur-md">
            {PRIMARY_NAV.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 sm:text-[13px] ${
                    active
                      ? "bg-[#0F3D2E] text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-950"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <Link
            href="/about"
            className="hidden items-center gap-2 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1.5 font-mono-meta text-[11px] font-medium text-slate-700 shadow-2xs backdrop-blur-md transition-all hover:border-emerald-600/40 hover:text-slate-950 md:inline-flex"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                appMode === "hosted"
                  ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]"
                  : "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.7)]"
              }`}
            />
            {appMode === "hosted" ? "Hosted Mode" : "Full Mode"}
          </Link>
        </div>

        {/* Complete 5-step pipeline bar */}
        {activeStepIndex >= 0 && (
          <div className="border-t border-slate-200/60 bg-slate-50/50">
            <div className="mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto px-4 py-2 sm:px-6">
              {WORKFLOW_STEPS.map((s, idx) => {
                const isCurrent = idx === activeStepIndex;
                const isPast = idx < activeStepIndex;
                const href =
                  s.step === "1"
                    ? "/"
                    : s.step === "2"
                      ? "/matches"
                      : s.step === "5"
                        ? "/tracker"
                        : null;

                const pillClass = `inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-medium transition-all ${
                  isCurrent
                    ? "bg-[#0F3D2E] text-white shadow-2xs"
                    : isPast
                      ? "bg-emerald-500/10 text-emerald-900 border border-emerald-500/20"
                      : "text-slate-400"
                }`;

                return (
                  <div key={s.step} className="flex items-center gap-2">
                    {href ? (
                      <Link href={href} className={`${pillClass} hover:opacity-85`}>
                        <span className="font-mono-meta text-[10px] opacity-80">
                          0{s.step}
                        </span>
                        <span>{s.label}</span>
                      </Link>
                    ) : (
                      <span className={pillClass}>
                        <span className="font-mono-meta text-[10px] opacity-80">
                          0{s.step}
                        </span>
                        <span>{s.label}</span>
                      </span>
                    )}
                    {idx < WORKFLOW_STEPS.length - 1 && (
                      <span className="text-[10px] text-slate-300">→</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>

      <footer className="border-t border-white/70 bg-white/55 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-4 py-6 text-xs text-slate-600 lg:flex-row lg:items-center sm:px-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="font-semibold text-slate-900">
                Outreach Compliance &amp; Runtime Mode
              </p>

              <div className="group relative inline-block">
                <span
                  tabIndex={0}
                  className={`cursor-help rounded-full border px-2.5 py-0.5 font-mono-meta text-[11px] font-medium ${
                    appMode === "hosted"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-900"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-900"
                  }`}
                >
                  {modeLabel}
                </span>
                <div className="pointer-events-none invisible absolute bottom-full left-0 z-30 mb-2 w-72 rounded-xl border border-slate-200 bg-white/95 p-3.5 text-xs leading-relaxed text-slate-600 opacity-0 shadow-xl backdrop-blur-xl transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                  <p className="font-semibold text-slate-900">
                    Hosted vs. Full Mode
                  </p>
                  <p className="mt-1">
                    <strong>Hosted</strong> runs zero-secret on Vercel with
                    TemplateProvider, browser pdf.js, and Ethereal test inbox.{" "}
                    <strong>Full</strong> runs locally via Docker Compose with
                    Ollama and Mailpit.
                  </p>
                </div>
              </div>
            </div>

            <p>
              Public business contact data only • Source &amp; verification
              method stored per address • LinkedIn URLs are outbound links only.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusMessage && (
              <span className="font-mono-meta text-[11px] text-emerald-800">
                {statusMessage}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleExport()}
              className="rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:bg-white"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:bg-white"
            >
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />

            {confirmReset ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800"
                >
                  Confirm Purge
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-300 hover:text-rose-700"
              >
                Purge Data
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
