import { createClient } from '@supabase/supabase-js';
import { apiUrl } from './api';
import { CHILD_READABLE_KEYS, CHILD_WRITABLE_KEYS, isAdultRole } from './childKeys';
import { isIdBearingArray, mergeIdArrays, MERGEABLE_ARRAY_KEYS, type SyncMergeConflict } from './syncMerge';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let syncEnabled = false;
let currentHouseholdId: string | null = null;
let currentMemberId: string | null = null;
let householdGeneration = 0;

// True while a login that is not an adult is signed in.
let childSession = false;

export function setSyncMemberId(id: string | null, role?: string) {
  currentMemberId = id;
  childSession = !!id && !!role && !isAdultRole(role);
  if (id) dropOtherMembersPrivateCache(id);
  if (childSession) dropAdultCache();
}

/** Whether the signed-in member may hold this household value on the device. */
function mayCache(key: string): boolean {
  if (!childSession) return true;
  return CHILD_READABLE_KEYS.has(key) || key.endsWith(`:owner:${currentMemberId}`);
}

// A pull only adds rows, so what an adult's session (or an older version of the
// app) left on this device stays until it is removed here. The offline queue is
// kept: it can hold an adult's edit that has not been sent yet.
function dropAdultCache(): void {
  try {
    const ls = globalThis.localStorage;
    if (!ls || typeof ls.length !== 'number' || typeof ls.key !== 'function') return;
    const doomed: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (key && !isDeviceKey(key) && !DEVICE_ONLY_KEYS.test(key) && !mayCache(key)) doomed.push(key);
    }
    doomed.forEach((key) => ls.removeItem(key));
    for (const mapKey of [...arrayBases.keys()]) {
      if (!mayCache(mapKey.slice(mapKey.indexOf(':') + 1))) arrayBases.delete(mapKey);
    }
    persistArrayBases();
  } catch { /* storage unavailable */ }
}

// An expired session leaves localStorage behind. On a shared tablet the next
// person must not inherit someone else's private lists.
function dropOtherMembersPrivateCache(memberId: string) {
  if (typeof localStorage === 'undefined') return;
  const stale: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.includes(':owner:') && !key.endsWith(`:owner:${memberId}`)) stale.push(key);
  }
  stale.forEach((key) => localStorage.removeItem(key));
}
const listeners: Set<(key: string) => void> = new Set();

const knownVersions = new Map<string, string>();

// Last acknowledged array for id-bearing keys, keyed by householdId:key.
// This is the three-way-merge base. It stays put while a local edit is
// queued so a later 409 can see what this device last agreed to.
const ARRAY_BASES_KEY = 'sync_array_bases';
const SYNC_CONFLICTS_KEY = 'sync_conflicts';
// Values that are never uploaded, so this device holds the only copy. They stay
// when a child signs in: unsent memory notes, saved places, game scores, and the
// edits kept for review in sync_conflicts. (dropAdultCache filters the bases.)
const DEVICE_ONLY_KEYS = /^(hermes_|arcade_|triad_fusion_|sync_|home_lat$|home_lon$|familyos_brain_battery$|gemini_daily_count$|coppa_pending_invite$|scanner_cloud_outlines$)/;
const arrayBases = new Map<string, unknown[]>();

function baseMapKey(householdId: string, key: string): string {
  return `${householdId}:${key}`;
}

function persistArrayBases(): void {
  try {
    const payload = [...arrayBases.entries()];
    if (payload.length) globalThis.localStorage?.setItem(ARRAY_BASES_KEY, JSON.stringify(payload));
    else globalThis.localStorage?.removeItem(ARRAY_BASES_KEY);
  } catch { /* storage unavailable */ }
}

function rememberArrayBase(householdId: string | null, key: string, value: unknown): void {
  if (!householdId || !mayCache(key) || !MERGEABLE_ARRAY_KEYS.has(key) || !isIdBearingArray(value)) return;
  arrayBases.set(baseMapKey(householdId, key), value);
  persistArrayBases();
}

function hydrateArrayBases(): void {
  try {
    const raw = globalThis.localStorage?.getItem(ARRAY_BASES_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const [mapKey, value] = entry;
      if (typeof mapKey === 'string' && isIdBearingArray(value)) arrayBases.set(mapKey, value);
    }
  } catch { /* ignore a corrupt cache */ }
}

hydrateArrayBases();

export interface SyncConflictNote {
  id: string;
  at: string;
  householdId: string;
  key: string;
  itemId: string;
  local: unknown;
  server: unknown;
  resolution: 'server';
  note: string;
}

function readConflictNotes(): SyncConflictNote[] {
  try {
    const raw = globalThis.localStorage?.getItem(SYNC_CONFLICTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is SyncConflictNote => {
      if (!value || typeof value !== 'object') return false;
      const note = value as SyncConflictNote;
      return typeof note.id === 'string' && typeof note.householdId === 'string'
        && typeof note.key === 'string' && typeof note.itemId === 'string'
        && typeof note.note === 'string' && note.resolution === 'server';
    });
  } catch { return []; }
}

function recordSyncConflicts(householdId: string, key: string, conflicts: SyncMergeConflict[]): void {
  if (!conflicts.length) return;
  const existing = readConflictNotes();
  const now = new Date().toISOString();
  for (const conflict of conflicts) {
    const localJson = JSON.stringify(conflict.local);
    const already = existing.some((note) => note.householdId === householdId
      && note.key === key && note.itemId === conflict.itemId && JSON.stringify(note.local) === localJson);
    if (already) continue;
    existing.push({
      id: crypto.randomUUID(),
      at: now,
      householdId,
      key,
      itemId: conflict.itemId,
      local: conflict.local,
      server: conflict.server,
      resolution: 'server',
      note: `Both this device and the server changed item ${conflict.itemId} in ${key}. The server copy was kept. The local copy is saved here for review.`,
    });
  }
  try {
    globalThis.localStorage?.setItem(SYNC_CONFLICTS_KEY, JSON.stringify(existing.slice(-50)));
  } catch { /* storage unavailable */ }
  notifyListeners(key);
}

/** Review notes for id-array items this device lost to the server. */
export function getSyncConflicts(): SyncConflictNote[] {
  if (!currentHouseholdId) return [];
  return readConflictNotes().filter((note) => note.householdId === currentHouseholdId);
}

function arraysEqual(a: unknown[], b: unknown[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function baseForPush(householdId: string, key: string): unknown[] {
  const queued = offlineQueue.find((item) => item.key === key && item.householdId === householdId);
  if (queued?.base !== undefined && isIdBearingArray(queued.base)) return queued.base;
  const stored = arrayBases.get(baseMapKey(householdId, key));
  return isIdBearingArray(stored) ? stored : [];
}

export function onSyncUpdate(cb: (key: string) => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function notifyListeners(key: string) {
  listeners.forEach(cb => cb(key));
}

// --- Offline queue ---
// Writes that couldn't reach the server are held here and replayed on the
// next 'online' event (or the next successful pull). Persisted to
// localStorage so an edit made while offline survives a page reload.
type QueuedWrite = {
  id: string;
  key: string;
  value: unknown;
  householdId: string | null;
  /** Array this device had last agreed to, captured when the edit was first queued. */
  base?: unknown;
  /** Server version that `base` came from. knownVersions does not survive a reload. */
  baseVersion?: string;
};
const OFFLINE_DB_NAME = 'familyos-sync';
const OFFLINE_STORE = 'writes';
const OFFLINE_LS_KEY = 'sync_offline_queue';

// Which household the localStorage data cache belongs to. Every synced value
// (messages, meds, bills, memory, ...) lives in localStorage and is only ever
// *overlaid* by a pull — so without this, signing into a second household on
// the same browser kept showing (and could push back) the first one's data.
const DATA_OWNER_KEY = 'sync_data_owner';

// Device-level keys that are not household data and must survive a purge.
// A kid's journal is never uploaded, so this device holds the only copy.
function isDeviceKey(key: string): boolean {
  return key === OFFLINE_LS_KEY || key === DATA_OWNER_KEY || key === 'theme'
    || key === 'hermes_voice_output' || key.startsWith('sb-')
    || key.startsWith('familyos_kid_journal_');
}

/** Removes every cached household value from localStorage, keeping only
 * device-level keys (auth session, theme, the offline write queue). */
export function purgeLocalHouseholdData(): void {
  try {
    const ls = globalThis.localStorage;
    if (!ls || typeof ls.length !== 'number' || typeof ls.key !== 'function') return;
    const doomed: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && !isDeviceKey(k)) doomed.push(k);
    }
    for (const k of doomed) ls.removeItem(k);
  } catch { /* storage unavailable */ }
}

/** Call on sign-out: drop the cache and the owner marker. */
export function clearLocalHouseholdCache(): void {
  purgeLocalHouseholdData();
  arrayBases.clear();
  try { globalThis.localStorage?.removeItem(DATA_OWNER_KEY); } catch { /* ignore */ }
}
const offlineQueue: QueuedWrite[] = readLocalQueue();
let syncingQueue = false;
let queueDb: Promise<IDBDatabase | null> | null = null;

function queueId(key: string, householdId: string | null): string {
  return `${householdId ?? 'legacy'}:${key}`;
}

function normalizeQueuedWrite(value: any): QueuedWrite | null {
  if (!value || typeof value.key !== 'string' || !value.key) return null;
  const householdId = typeof value.householdId === 'string' ? value.householdId : null;
  const queued: QueuedWrite = {
    id: queueId(value.key, householdId),
    key: value.key,
    value: value.value,
    householdId,
  };
  if (value.base !== undefined && MERGEABLE_ARRAY_KEYS.has(value.key)) {
    queued.base = value.base;
    if (typeof value.baseVersion === 'string') queued.baseVersion = value.baseVersion;
  }
  return queued;
}

function readLocalSnapshot(): string | null {
  try { return globalThis.localStorage?.getItem(OFFLINE_LS_KEY) ?? null; }
  catch (error) { console.warn('Local offline queue is unavailable', error); return null; }
}

function writeLocalSnapshot(snapshot: QueuedWrite[]): void {
  try {
    if (snapshot.length) globalThis.localStorage?.setItem(OFFLINE_LS_KEY, JSON.stringify(snapshot));
    else globalThis.localStorage?.removeItem(OFFLINE_LS_KEY);
  } catch (error) { console.warn('Local offline queue fallback could not be saved', error); }
}

function readLocalQueue(): QueuedWrite[] {
  try {
    const saved = readLocalSnapshot();
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeQueuedWrite).filter((item): item is QueuedWrite => item !== null);
  } catch (e) {
    console.warn('Failed to read local offline queue', e);
    return [];
  }
}

function getQueueDb(): Promise<IDBDatabase | null> {
  if (queueDb !== null) return queueDb;
  queueDb = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const request = indexedDB.open(OFFLINE_DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(OFFLINE_STORE)) {
          request.result.createObjectStore(OFFLINE_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return queueDb;
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

async function readIndexedQueue(db: IDBDatabase): Promise<QueuedWrite[]> {
  const tx = db.transaction(OFFLINE_STORE, 'readonly');
  const done = transactionDone(tx);
  const request = tx.objectStore(OFFLINE_STORE).getAll();
  const items = await new Promise<unknown[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as unknown[]);
    request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
  });
  await done;
  return items.map(normalizeQueuedWrite).filter((item): item is QueuedWrite => item !== null);
}

let persistenceChain: Promise<void> = Promise.resolve();
function persistQueue(): Promise<void> {
  const snapshot = offlineQueue.map(item => ({ ...item }));
  const write = persistenceChain.then(async () => {
    const db = await getQueueDb();
    if (!db) {
      writeLocalSnapshot(snapshot);
      return;
    }
    try {
      const tx = db.transaction(OFFLINE_STORE, 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore(OFFLINE_STORE);
      store.clear();
      snapshot.forEach(item => store.put(item));
      await done;
      writeLocalSnapshot([]);
    } catch (error) {
      console.warn('IndexedDB queue write failed; retaining localStorage copy', error);
      writeLocalSnapshot(snapshot);
    }
  });
  persistenceChain = write.catch(() => {});
  return write;
}

const queueReady: Promise<void> = (async () => {
  try {
    const db = await getQueueDb();
    if (!db) return;
    const hasLocalSnapshot = !!readLocalSnapshot();
    if (!hasLocalSnapshot) {
      const stored = await readIndexedQueue(db);
      offlineQueue.splice(0, offlineQueue.length, ...stored);
    }
    // A local snapshot is authoritative: it may be the last complete fallback
    // after an interrupted database operation, or the legacy queue being moved.
    await persistQueue();
  } catch (error) {
    // Keep the queue usable in memory if storage initialization is unavailable.
    // In particular, never replace IndexedDB with an empty snapshot after a
    // failed read.
    console.warn('Offline queue initialization failed; retaining in-memory state', error);
  }
})();

function isQueued(key: string, householdId: string | null = currentHouseholdId): boolean {
  return householdId !== null && offlineQueue.some(item => item.key === key
    && item.householdId === householdId);
}

export function isWriteQueued(key: string): boolean {
  return isQueued(key);
}


export interface OfflineSyncSnapshot {
  online: boolean;
  syncing: boolean;
  pendingWrites: number;
  unassignedWrites: number;
}

let cachedSnapshot: OfflineSyncSnapshot | null = null;

export function getOfflineSyncSnapshot(): OfflineSyncSnapshot {
  const current = getOfflineSyncStatus();
  if (
    cachedSnapshot &&
    cachedSnapshot.online === current.online &&
    cachedSnapshot.syncing === current.syncing &&
    cachedSnapshot.pendingWrites === current.pendingWrites &&
    cachedSnapshot.unassignedWrites === current.unassignedWrites
  ) {
    return cachedSnapshot;
  }
  cachedSnapshot = current;
  return current;
}

export function subscribeOfflineSyncStatus(callback: () => void): () => void {
  const unsub = onSyncUpdate(() => callback());
  if (typeof window !== 'undefined') {
    window.addEventListener('online', callback);
    window.addEventListener('offline', callback);
    return () => {
      unsub();
      window.removeEventListener('online', callback);
      window.removeEventListener('offline', callback);
    };
  }
  return unsub;
}
export function getOfflineSyncStatus() {
  return {
    online: typeof navigator === 'undefined' || navigator.onLine,
    syncing: syncingQueue,
    pendingWrites: offlineQueue.filter(item => item.householdId === currentHouseholdId).length,
    unassignedWrites: offlineQueue.filter(item => item.householdId === null).length,
  };
}

// Store a failed write for later replay. Whole-value blobs, so a newer
// queued write for the same key supersedes the older one — replaying a
// stale value would clobber the newer edit.
async function enqueueOfflineWrite(key: string, value: unknown, householdId: string | null) {
  await queueReady;
  const id = queueId(key, householdId);
  const idx = offlineQueue.findIndex(item => item.id === id);
  const previous = idx >= 0 ? offlineQueue[idx] : undefined;
  // Keep the base from the first queued edit. A later edit to the same key
  // still has to merge against the last acknowledged server array.
  const base = previous?.base !== undefined
    ? previous.base
    : (householdId && MERGEABLE_ARRAY_KEYS.has(key)
      ? arrayBases.get(baseMapKey(householdId, key))
      : undefined);
  const baseVersion = previous?.base !== undefined
    ? previous.baseVersion
    : knownVersions.get(`${householdId}:${key}`);
  const queued: QueuedWrite = {
    id, key, value, householdId,
    ...(base !== undefined ? { base } : {}),
    ...(base !== undefined && baseVersion !== undefined ? { baseVersion } : {}),
  };
  if (idx >= 0) offlineQueue[idx] = queued;
  else offlineQueue.push(queued);
  await persistQueue();
  // Surface the queued state to optimistic-UI hooks immediately so a
  // pending indicator appears right when the offline edit is registered.
  notifyListeners('*');
}

async function clearQueuedWrite(key: string, householdId: string | null) {
  await queueReady;
  const id = queueId(key, householdId);
  const idx = offlineQueue.findIndex(item => item.id === id);
  if (idx >= 0) {
    offlineQueue.splice(idx, 1);
    await persistQueue();
  }
}

// Flush the queue once we're back online and a household is synced.
async function flushOfflineQueue() {
  if (syncingQueue || !syncEnabled || !currentHouseholdId) return;
  syncingQueue = true;
  notifyListeners('*');
  // Edits the server refused for this login. They stay queued: the queue belongs
  // to the household, so on a shared tablet a child can be signed in while an
  // adult's edit is waiting. It is sent when an adult next signs in.
  const refused = new Set<string>();
  try {
    await queueReady;
    while (syncEnabled && currentHouseholdId) {
      const householdId = currentHouseholdId;
      const index = offlineQueue.findIndex(item => item.householdId === householdId && !refused.has(item.id));
      // Legacy entries have no trustworthy owner. Keep them quarantined instead
      // of replaying them into whichever household signs in next.
      if (index < 0) break;
      const item = offlineQueue[index];
      await pushToCloudInHousehold(item.key, item.value, householdId);
      if (!isQueued(item.key, householdId)) continue;
      // Still queued. A failure worth retrying was queued again as a new object:
      // stop until the next flush. The same object means the server refused it:
      // skip it so it cannot hold up the edits behind it.
      if (!offlineQueue.includes(item)) break;
      refused.add(item.id);
    }
  } finally {
    syncingQueue = false;
    notifyListeners('*');
  }
}

export async function retryOfflineWrites(): Promise<void> {
  await flushOfflineQueue();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushOfflineQueue(); });
  window.addEventListener('load', () => {
    if (navigator.onLine) void flushOfflineQueue();
  });
}

function stripForeignOwnerItems(value: unknown, viewerMemberId: string | null): unknown {
  if (!Array.isArray(value)) return value;
  return value.filter((item) => {
    if (!item || typeof item !== 'object') return true;
    const row = item as { visibility?: unknown; ownerMemberId?: unknown };
    if (row.visibility !== 'owner') return true;
    if (!viewerMemberId) return false;
    return row.ownerMemberId === viewerMemberId;
  });
}

/** Puts back this household's unsent edits that are no longer on the device. A
 * purge or a child's session removed them, and a pull skips queued keys, so the
 * adult would otherwise see an empty list and could save it. */
function restoreQueuedEdits(householdId: string): void {
  try {
    for (const item of offlineQueue) {
      if (item.householdId !== householdId || !mayCache(item.key)) continue;
      if (localStorage.getItem(item.key) === null) localStorage.setItem(item.key, JSON.stringify(item.value));
    }
  } catch { /* storage unavailable */ }
}

export async function pullFromCloud(householdId: string): Promise<void> {
  const generation = ++householdGeneration;
  try {
    if (currentHouseholdId !== householdId) {
      currentHouseholdId = null;
      syncEnabled = false;
      knownVersions.clear();
      arrayBases.clear();
    }
    await queueReady;
    // The cache belongs to a different household: wipe it before anything
    // can render it. (Unknown owner = pre-fix cache; wiped after the fetch
    // succeeds, below, so an offline first load isn't left empty.)
    const cacheOwner = localStorage.getItem(DATA_OWNER_KEY);
    const foreignCache = cacheOwner !== null && cacheOwner !== householdId;
    if (foreignCache) purgeLocalHouseholdData();
    const { data, error } = await supabase
      .from('family_data')
      .select('key, value, updated_at')
      .eq('household_id', householdId);
    if (generation !== householdGeneration) return;
    if (error) {
      console.warn('Sync pull failed:', error.message);
      restoreQueuedEdits(householdId);
      return;
    }
    if (cacheOwner === null || foreignCache) {
      if (cacheOwner === null) purgeLocalHouseholdData();
    }
    restoreQueuedEdits(householdId);
    localStorage.setItem(DATA_OWNER_KEY, householdId);
    for (const row of data ?? []) {
      // Never clobber a write still sitting in the offline queue — the
      // local value is newer than what the server has. It'll be replayed
      // after the queue flushes.
      if (isQueued(row.key, householdId) || !mayCache(row.key)) continue;
      const safeValue = stripForeignOwnerItems(row.value, currentMemberId);
      localStorage.setItem(row.key, JSON.stringify(safeValue));
      if (row.updated_at) knownVersions.set(`${householdId}:${row.key}`, row.updated_at);
      rememberArrayBase(householdId, row.key, safeValue);
    }
    currentHouseholdId = householdId;
    syncEnabled = true;
    void flushOfflineQueue();
    notifyListeners('*');
  } catch (e) {
    if (generation === householdGeneration) restoreQueuedEdits(householdId);
    console.warn('Sync unavailable, running offline');
  }
}

const WRITE_SECRET = import.meta.env.VITE_DATA_WRITE_SECRET || '';

// Per-key write serialization — see comment history; coalesces in-flight
// pushes so knownVersions stays current between sends.
const pending = new Map<string, Promise<boolean>>();
const queuedValue = new Map<string, unknown>();

export function pushToCloud(key: string, value: unknown): Promise<boolean> {
  return pushToCloudInHousehold(key, value, currentHouseholdId);
}

function pushToCloudInHousehold(key: string, value: unknown, householdId: string | null): Promise<boolean> {
  const scope = `${householdId ?? 'unassigned'}:${key}`;
  const inFlight = pending.get(scope);
  if (inFlight !== undefined) {
    queuedValue.set(scope, value);
    return inFlight;
  }
  const startBase = householdId && MERGEABLE_ARRAY_KEYS.has(key) ? baseForPush(householdId, key) : undefined;
  const run = doPush(key, value, householdId, 0, undefined, startBase).then(async (result) => {
    pending.delete(scope);
    if (queuedValue.has(scope)) {
      // A newer edit arrived while this push was in flight — send it next;
      // it supersedes this value whether this one succeeded or not.
      const next = queuedValue.get(scope);
      queuedValue.delete(scope);
      return pushToCloudInHousehold(key, next, householdId);
    }
    if (result.ok) {
      await clearQueuedWrite(key, householdId);
      return true;
    }
    if ('conflict' in result && result.conflict) {
      // A 409 we could not merge (or a merge that lost its one retry) already
      // adopted the server's value. Retaining this losing local revision
      // would suppress the same remote value and block later replay.
      await clearQueuedWrite(key, householdId);
      return false;
    }
    if ('retryable' in result && result.retryable) {
      // Network/upstream failure — hold the latest value in the offline
      // queue so it's not lost. A merged 409 retries inside doPush; if that
      // retry cannot reach the server, the queued value is still the edit
      // that was in hand and the saved base lets the next flush merge again.
      await enqueueOfflineWrite(key, value, householdId);
    }
    return false;
  });
  pending.set(scope, run);
  return run;
}

// Discriminated result so callers can tell "transient failure, retry later"
// (network error, 5xx) from "permanent, don't retry" (409 conflict — we
// adopted the cloud's value, replaying ours would clobber it). Id-bearing
// arrays get one three-way merge and one retry before that adoption.
type PushResult = { ok: true } | { ok: false; retryable: boolean; conflict?: boolean };

async function doPush(
  key: string,
  value: unknown,
  householdId: string | null = currentHouseholdId,
  attempt = 0,
  expectedOverride?: string,
  startBase?: unknown[],
): Promise<PushResult> {
  // The server refuses these. Do not queue one: a child's device does not hold
  // the real value, so a queued save could replace it when an adult signs in.
  if (childSession && !CHILD_WRITABLE_KEYS.has(key)) return { ok: false, retryable: false };
  if (!syncEnabled || !householdId || currentHouseholdId !== householdId) return { ok: false, retryable: true };

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const accessToken = session?.access_token;
    if (!accessToken) return { ok: false, retryable: true };
    if (currentHouseholdId !== householdId) return { ok: false, retryable: true };

    const res = await fetch(apiUrl('/api/data-write'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-write-secret': WRITE_SECRET,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        // householdId is transitional: the new server (commit 65be63d+) resolves
        // householdId from the Authorization header and ignores this field, but
        // an old, not-yet-redeployed server still requires it in the body. Safe
        // to remove once every server instance is confirmed running 65be63d+.
        key, value, householdId,
        expectedUpdatedAt: expectedOverride
          ?? knownVersions.get(`${householdId}:${key}`)
          ?? offlineQueue.find((item) => item.id === queueId(key, householdId))?.baseVersion,
      }),
    });
    if (res.status === 409) {
      const detail = await res.json().catch(() => null);
      const serverValue = detail?.current;
      const serverUpdatedAt = typeof detail?.currentUpdatedAt === 'string' ? detail.currentUpdatedAt : null;
      if (
        attempt === 0
        && householdId
        && serverUpdatedAt
        && MERGEABLE_ARRAY_KEYS.has(key)
        && isIdBearingArray(value)
        && isIdBearingArray(serverValue)
      ) {
        const { merged, conflicts } = mergeIdArrays(startBase ?? baseForPush(householdId, key), value, serverValue);
        recordSyncConflicts(householdId, key, conflicts);
        if (arraysEqual(merged, serverValue)) {
          if (currentHouseholdId === householdId && mayCache(key)) {
            localStorage.setItem(key, JSON.stringify(serverValue));
            notifyListeners(key);
          }
          knownVersions.set(`${householdId}:${key}`, serverUpdatedAt);
          rememberArrayBase(householdId, key, serverValue);
          return { ok: true };
        }
        if (currentHouseholdId === householdId && mayCache(key)) {
          localStorage.setItem(key, JSON.stringify(merged));
          notifyListeners(key);
        }
        return doPush(key, merged, householdId, attempt + 1, serverUpdatedAt, startBase);
      }
      if (serverValue !== undefined && currentHouseholdId === householdId && mayCache(key)) {
        localStorage.setItem(key, JSON.stringify(serverValue));
        if (serverUpdatedAt) knownVersions.set(`${householdId}:${key}`, serverUpdatedAt);
        notifyListeners(key);
      }
      if (householdId && serverUpdatedAt) rememberArrayBase(householdId, key, serverValue);
      return { ok: false, retryable: false, conflict: true };
    }
    if (!res.ok) {
      console.warn(`Sync push failed for "${key}": ${res.status}`);
      // 401/429 are transient from the client's perspective (expired token about to
      // refresh, or a burst rate-limit window) — worth another attempt, not a permanent
      // drop. 400/403 are genuine client errors (malformed body, server-managed key)
      // where retrying the same payload will never succeed.
      return { ok: false, retryable: res.status >= 500 || res.status === 401 || res.status === 429 };
    }
    const body = await res.json().catch(() => null);
    if (body?.updatedAt && householdId) knownVersions.set(`${householdId}:${key}`, body.updatedAt);
    rememberArrayBase(householdId, key, value);
    return { ok: true };
  } catch (e) {
    console.warn(`Sync push failed for "${key}" (network):`, e);
    return { ok: false, retryable: true };
  }
}

export function subscribeToRealtime(householdId: string): () => void {
  let active = true;
  const channel = supabase
    .channel('family_data_changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'family_data', filter: `household_id=eq.${householdId}` },
      (payload) => {
        if (!active) return;
        if (payload.new && typeof payload.new === 'object' && 'key' in payload.new) {
          const row = payload.new as { key: string; value: unknown; updated_at?: string };
          // Don't apply a remote change to a key we have a queued local
          // write for — the queued edit is newer and reconciles after flush.
          if (isQueued(row.key, householdId) || !mayCache(row.key)) return;
          const safeValue = stripForeignOwnerItems(row.value, currentMemberId);
          localStorage.setItem(row.key, JSON.stringify(safeValue));
          if (row.updated_at) knownVersions.set(`${householdId}:${row.key}`, row.updated_at);
          rememberArrayBase(householdId, row.key, safeValue);
          notifyListeners(row.key);
        }
      }
    )
    .subscribe();

  return () => {
    if (!active) return;
    active = false;
    void supabase.removeChannel(channel).catch(() => {
      console.warn('Could not remove the household realtime channel.');
    });
  };
}

export function applyServerUpdatedLists(lists: Record<string, unknown[]> | undefined): void {
  if (!lists || typeof lists !== 'object') return;
  for (const [key, rows] of Object.entries(lists)) {
    if (!Array.isArray(rows)) continue;
    if (key.includes(':owner:')) {
      if (currentMemberId && !key.endsWith(`:owner:${currentMemberId}`)) continue;
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(rows));
        globalThis.window?.dispatchEvent(new Event('hermes-private-changed'));
      } catch { /* storage unavailable */ }
      continue;
    }
    if (isQueued(key, currentHouseholdId) || !mayCache(key)) continue;
    const safeValue = stripForeignOwnerItems(rows, currentMemberId);
    let nextValue: unknown = safeValue;
    if (MERGEABLE_ARRAY_KEYS.has(key) && isIdBearingArray(safeValue)) {
      try {
        const rawLocal = globalThis.localStorage?.getItem(key);
        const localParsed = rawLocal ? JSON.parse(rawLocal) : null;
        if (isIdBearingArray(localParsed)) {
          const base = arrayBases.get(baseMapKey(currentHouseholdId ?? '', key)) ?? [];
          nextValue = mergeIdArrays(base, localParsed, safeValue).merged;
        }
      } catch { /* fallback to server array */ }
    }
    try {
      globalThis.localStorage?.setItem(key, JSON.stringify(nextValue));
      rememberArrayBase(currentHouseholdId, key, nextValue);
      notifyListeners(key);
    } catch { /* storage unavailable */ }
  }
}

export function isSyncEnabled() { return syncEnabled; }
