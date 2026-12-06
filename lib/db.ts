import { openDB, type IDBPDatabase } from "idb";
import { z } from "zod";
import {
  OutreachSchema,
  UserProfileSchema,
  type Outreach,
  type UserProfile,
} from "@/lib/schemas";

const DB_NAME = "reachout-db";
const DB_VERSION = 1;
const STORE_NAME = "kv";

const KEYS = {
  profile: "userProfile",
  outreach: "outreachList",
  optedOut: "optedOutFounders",
} as const;

const LEGACY_KEYS = {
  profile: "reachout:userProfile:v1",
  outreach: "reachout:outreachTracker:v1",
  optedOut: "reachout:optedOutFounders:v1",
} as const;

const ExportBundleSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  userProfile: UserProfileSchema.nullable(),
  outreachList: z.array(OutreachSchema),
  optedOutFounderIds: z.array(z.string()),
});

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    });
  }
  return dbPromise;
}

async function readKey<T>(
  key: string,
  legacyKey: string
): Promise<T | null> {
  const db = getDb();
  if (!db) return null;
  const conn = await db;
  const val = (await conn.get(STORE_NAME, key)) as T | undefined;
  if (val !== undefined) return val;

  // One-time migration from legacy localStorage if present
  try {
    const raw = window.localStorage.getItem(legacyKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    await conn.put(STORE_NAME, parsed, key);
    return parsed;
  } catch {
    return null;
  }
}

async function writeKey(key: string, value: unknown): Promise<void> {
  const db = getDb();
  if (!db) return;
  const conn = await db;
  await conn.put(STORE_NAME, value, key);
}

export async function loadProfileFromDb(): Promise<UserProfile | null> {
  const raw = await readKey<unknown>(KEYS.profile, LEGACY_KEYS.profile);
  if (!raw) return null;
  const parsed = UserProfileSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function saveProfileToDb(profile: UserProfile): Promise<void> {
  const validated = UserProfileSchema.parse(profile);
  await writeKey(KEYS.profile, validated);
}

export async function loadOutreachFromDb(): Promise<Outreach[]> {
  const raw = await readKey<unknown>(KEYS.outreach, LEGACY_KEYS.outreach);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => OutreachSchema.safeParse(item))
    .filter((r): r is { success: true; data: Outreach } => r.success)
    .map((r) => r.data);
}

export async function saveOutreachToDb(items: Outreach[]): Promise<void> {
  await writeKey(KEYS.outreach, items);
}

export async function upsertOutreachInDb(entry: Outreach): Promise<Outreach[]> {
  const validated = OutreachSchema.parse(entry);
  const existing = await loadOutreachFromDb();
  const idx = existing.findIndex((i) => i.founderId === validated.founderId);
  const next =
    idx >= 0
      ? existing.map((i, pos) => (pos === idx ? validated : i))
      : [validated, ...existing];
  await saveOutreachToDb(next);
  return next;
}

export async function getOutreachForFounderFromDb(
  founderId: string
): Promise<Outreach | undefined> {
  const list = await loadOutreachFromDb();
  return list.find((i) => i.founderId === founderId);
}

export async function loadOptedOutFromDb(): Promise<string[]> {
  const raw = await readKey<unknown>(KEYS.optedOut, LEGACY_KEYS.optedOut);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string");
}

export async function optOutFounderInDb(founderId: string): Promise<string[]> {
  const current = await loadOptedOutFromDb();
  const next = current.includes(founderId) ? current : [...current, founderId];
  await writeKey(KEYS.optedOut, next);
  const remaining = (await loadOutreachFromDb()).filter(
    (e) => e.founderId !== founderId
  );
  await saveOutreachToDb(remaining);
  return next;
}

export async function restoreOptedOutInDb(founderId: string): Promise<string[]> {
  const next = (await loadOptedOutFromDb()).filter((id) => id !== founderId);
  await writeKey(KEYS.optedOut, next);
  return next;
}

export async function clearAllDbState(): Promise<void> {
  const db = getDb();
  if (db) {
    const conn = await db;
    await conn.clear(STORE_NAME);
  }
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LEGACY_KEYS.profile);
    window.localStorage.removeItem(LEGACY_KEYS.outreach);
    window.localStorage.removeItem(LEGACY_KEYS.optedOut);
  }
}

export async function exportReachoutStateJson(): Promise<string> {
  const [userProfile, outreachList, optedOutFounderIds] = await Promise.all([
    loadProfileFromDb(),
    loadOutreachFromDb(),
    loadOptedOutFromDb(),
  ]);
  const bundle = ExportBundleSchema.parse({
    version: 1,
    exportedAt: new Date().toISOString(),
    userProfile,
    outreachList,
    optedOutFounderIds,
  });
  return JSON.stringify(bundle, null, 2);
}

export async function importReachoutStateJson(rawJson: string): Promise<{
  importedProfile: boolean;
  outreachCount: number;
  optedOutCount: number;
}> {
  const parsed = ExportBundleSchema.parse(JSON.parse(rawJson));
  if (parsed.userProfile) {
    await saveProfileToDb(parsed.userProfile);
  }
  await saveOutreachToDb(parsed.outreachList);
  await writeKey(KEYS.optedOut, parsed.optedOutFounderIds);
  return {
    importedProfile: Boolean(parsed.userProfile),
    outreachCount: parsed.outreachList.length,
    optedOutCount: parsed.optedOutFounderIds.length,
  };
}
