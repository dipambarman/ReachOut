"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { loadOutreachFromDb, saveOutreachToDb } from "@/lib/db";
import type {
  Founder,
  Outreach,
  OutreachStatus,
  Startup,
} from "@/lib/schemas";

const STATUS_OPTIONS: { value: OutreachStatus; label: string; style: string }[] =
  [
    {
      value: "drafted",
      label: "Drafted",
      style: "border-slate-300/80 bg-slate-100/80 text-slate-700",
    },
    {
      value: "testSent",
      label: "Test-sent",
      style: "border-emerald-500/30 bg-emerald-500/10 text-emerald-900",
    },
    {
      value: "replied",
      label: "Replied",
      style: "border-[#0F3D2E] bg-[#0F3D2E] text-white",
    },
    {
      value: "followUpDue",
      label: "Follow-up due",
      style: "border-amber-500/30 bg-amber-500/10 text-amber-900",
    },
    {
      value: "closed",
      label: "Closed",
      style: "border-slate-300 bg-slate-200/80 text-slate-600",
    },
  ];

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function TrackerClient({
  founders,
  startups,
}: {
  founders: Founder[];
  startups: Startup[];
}) {
  const [items, setItems] = useState<Outreach[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>("all");

  useEffect(() => {
    void loadOutreachFromDb()
      .then((list) => {
        setItems(list);
      })
      .catch(() => {
        setStorageError("Browser storage is unavailable in this session.");
      })
      .finally(() => {
        setLoaded(true);
      });
  }, []);

  const founderMap = useMemo(
    () => new Map(founders.map((f) => [f.id, f])),
    [founders]
  );
  const startupMap = useMemo(
    () => new Map(startups.map((s) => [s.id, s])),
    [startups]
  );

  function updateEntry(
    id: string,
    patch: Partial<Pick<Outreach, "status" | "notes" | "followUpAt">>
  ) {
    setItems((prev) => {
      const next = prev.map((entry) =>
        entry.id === id
          ? { ...entry, ...patch, lastActionAt: new Date().toISOString() }
          : entry
      );
      void saveOutreachToDb(next);
      return next;
    });
  }

  function removeEntry(id: string) {
    setItems((prev) => {
      const next = prev.filter((e) => e.id !== id);
      void saveOutreachToDb(next);
      return next;
    });
  }

  const statusCounts = useMemo(() => {
    const counts: Record<OutreachStatus, number> = {
      drafted: 0,
      testSent: 0,
      replied: 0,
      followUpDue: 0,
      closed: 0,
    };
    for (const item of items) counts[item.status]++;
    return counts;
  }, [items]);

  const filtered = useMemo(
    () =>
      items.filter((i) =>
        filterStatus === "all" ? true : i.status === filterStatus
      ),
    [items, filterStatus]
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  if (!loaded) {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="surface-card h-20 animate-pulse" />
          ))}
        </div>
        <div className="surface-card h-48 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/70 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow text-emerald-800">Step 05 • Outreach Ledger</p>
          <h1 className="font-display mt-2 text-3xl font-medium tracking-tight text-slate-950 sm:text-4xl">
            Outreach Tracker
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Monitor test-sent emails, public test inbox previews, scheduled
            follow-ups, and reply notes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setFilterStatus("all")}
          className="self-start rounded-xl border border-white/90 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-md hover:bg-white"
        >
          Show All ({items.length})
        </button>
      </div>

      {storageError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900"
        >
          {storageError}
        </div>
      )}

      {/* Clickable 5-Stage Pipeline Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {STATUS_OPTIONS.map((opt) => {
          const active = filterStatus === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => setFilterStatus(active ? "all" : opt.value)}
              className={`surface-card px-4 py-3.5 text-left transition-all ${
                active
                  ? "border-emerald-700 ring-1 ring-emerald-700"
                  : "hover:-translate-y-0.5 hover:shadow-md"
              }`}
            >
              <p className="eyebrow text-slate-500">{opt.label}</p>
              <p className="font-mono-meta mt-1 text-2xl font-bold text-slate-950">
                {statusCounts[opt.value]}
              </p>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card p-12 text-center">
          <h2 className="font-display text-2xl font-medium text-slate-950">
            {items.length === 0
              ? "No outreach entries recorded yet"
              : "No entries in this status"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Open any matched founder to save a claims-checked draft or send a
            guarded test email.
          </p>
          <Link
            href="/matches"
            className="mt-5 inline-block rounded-xl bg-[#0F3D2E] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#14533F]"
          >
            Browse Matches
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => {
            const founder = founderMap.get(entry.founderId);
            const startup = founder
              ? startupMap.get(founder.startupId)
              : undefined;
            const statusMeta = STATUS_OPTIONS.find(
              (s) => s.value === entry.status
            );
            const isOverdue =
              Boolean(entry.followUpAt) &&
              entry.followUpAt! <= todayIso &&
              entry.status !== "replied" &&
              entry.status !== "closed";

            return (
              <article key={entry.id} className="surface-card p-5">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/founders/${entry.founderId}`}
                        className="text-base font-semibold text-slate-950 hover:text-emerald-800 hover:underline"
                      >
                        {founder?.name ?? entry.founderId}
                      </Link>
                      {startup && (
                        <span className="text-sm text-slate-500">
                          • {startup.name}
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono-meta text-[11px] font-medium ${
                          statusMeta?.style ?? ""
                        }`}
                      >
                        {statusMeta?.label ?? entry.status}
                      </span>
                      {isOverdue && (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono-meta text-[11px] font-semibold text-amber-900">
                          Follow-up Due
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">
                      {entry.subject}
                    </p>
                    <p className="mt-1 font-mono-meta text-[11px] text-slate-400">
                      Last action:{" "}
                      {new Date(entry.lastActionAt).toLocaleString()} •{" "}
                      {entry.claimsMap.length} checked claim(s)
                      {entry.previewUrl && (
                        <>
                          {" • "}
                          <a
                            href={entry.previewUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="Note: Ethereal preview links are public to anyone with the URL."
                            className="font-semibold text-emerald-800 underline"
                          >
                            Test Preview (Public URL) ↗
                          </a>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Outreach status for ${founder?.name ?? entry.founderId}`}
                      value={entry.status}
                      onChange={(e) =>
                        updateEntry(entry.id, {
                          status: e.target.value as OutreachStatus,
                        })
                      }
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white/85 px-2.5 py-1.5 text-xs font-medium text-slate-800 sm:flex-none"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <Link
                      href={`/outreach/${entry.founderId}`}
                      className="rounded-xl border border-slate-200 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-white"
                    >
                      Edit Email
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeEntry(entry.id)}
                      className="rounded-xl px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 border-t border-slate-200/70 pt-4 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor={`followup-${entry.id}`}
                      className="eyebrow block text-slate-500"
                    >
                      Follow-up Schedule
                    </label>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <input
                        id={`followup-${entry.id}`}
                        type="date"
                        value={entry.followUpAt ?? ""}
                        onChange={(e) =>
                          updateEntry(entry.id, {
                            followUpAt: e.target.value || null,
                          })
                        }
                        className="rounded-lg border border-slate-200 bg-white/75 px-2.5 py-1 font-mono-meta text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateEntry(entry.id, { followUpAt: addDaysIso(3) })
                        }
                        className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-mono-meta text-[11px] text-slate-600 hover:bg-white"
                      >
                        +3d
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEntry(entry.id, { followUpAt: addDaysIso(7) })
                        }
                        className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 font-mono-meta text-[11px] text-slate-600 hover:bg-white"
                      >
                        +7d
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-7">
                    <label
                      htmlFor={`notes-${entry.id}`}
                      className="eyebrow block text-slate-500"
                    >
                      Notes
                    </label>
                    <input
                      id={`notes-${entry.id}`}
                      type="text"
                      value={entry.notes}
                      onChange={(e) =>
                        updateEntry(entry.id, { notes: e.target.value })
                      }
                      placeholder="Add reply summary or follow-up reminder..."
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/75 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
