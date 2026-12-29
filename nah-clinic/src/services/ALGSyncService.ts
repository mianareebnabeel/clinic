import type { SupabaseClient } from '@supabase/supabase-js';
import type { ALGDb, ALGDashNote, ALGDietTemplate, ALGRxTemplate } from '../types/ALGTypes';
import { ALG_DEFAULT_SUGAR_SLOTS, algNormalizeLoadedDb } from './ALGMigration';
import { ALG_DEFAULT_MEDICINE_NAMES } from './ALGDefaultMedicines';
import { ALG_HR_COMBINATIONS } from './ALGHrCombinations';
import { algDefaultDietTemplates } from './ALGDietDefaults';

/*
 * Offline-first sync (Phase 12).
 *
 * The browser's localStorage is always the working copy: the app works fully
 * offline, every save lands locally first, and nothing here ever deletes or
 * overwrites local data on a failed sync. Whenever the internet is available
 * the app pushes its changed rows to Supabase and pulls newer rows down.
 *
 * How a change is tracked: ALGApp compares the old and new db on every save
 * (algDiffDb) and records the changed record ids in a small "dirty set"
 * (nahClinicDirty_v1). A deleted record stays in the dirty set as a tombstone
 * (deleted: true) so the delete propagates to other devices instead of the
 * record coming back from the cloud on the next pull.
 *
 * Merge rule: last-write-wins per record, by updated_at. Counters are the
 * exception — they always take the maximum on sync. (That does NOT stop two
 * offline devices issuing the same number: the max-merge only helps after a
 * sync. Duplicates are repaired at load time by ALGMigration — see D1/D2.)
 *
 * Pushes are stamped with the PUSH time (max(now, edit time)), never the
 * stale edit time: a stale stamp lets another device's pull watermark skip
 * the row forever, diverging the two devices silently (C1). The meta row
 * (settings/counters/slots/note/templates) is merged field-by-field on push:
 * a counter bump on one device must never wipe another device's settings
 * (A1/A2).
 *
 * KNOWN LIMIT (v2.2.19, m10): last-write-wins trusts the devices' clocks.
 * A server-stamped updated_at (e.g. a Postgres trigger) was evaluated and
 * deliberately NOT adopted: the C1 fix relies on the client advancing its
 * watermarks/`seen` to the pushedAt value IT stamped, and a server trigger
 * would store a different value — pulls could then re-fetch rows forever,
 * or (if the server clock ran behind a client clock) skip rows entirely,
 * reintroducing exactly the silent divergence C1 fixed. The mitigation in
 * place is push-time stamping with max(now, edit time): a clock that runs
 * fast only makes its own rows win, it cannot make another device's rows
 * invisible. Keep both devices' clocks on automatic time.
 */

export type ALGSyncEntityKey =
  | 'patients' | 'prescriptions' | 'medicines' | 'compounds' | 'visits' | 'payments'
  | 'notes' | 'bpReadings' | 'sugarReadings' | 'appointments' | 'expenses'
  | 'dietTemplates' | 'dietAssignments' | 'stockMovements';

interface ALGEntityDef { key: ALGSyncEntityKey; table: string }

export const ALG_SYNC_ENTITIES: ALGEntityDef[] = [
  { key: 'patients', table: 'clinic_patients' },
  { key: 'prescriptions', table: 'clinic_prescriptions' },
  { key: 'medicines', table: 'clinic_medicines' },
  { key: 'compounds', table: 'clinic_compounds' },
  { key: 'visits', table: 'clinic_visits' },
  { key: 'payments', table: 'clinic_payments' },
  { key: 'notes', table: 'clinic_notes' },
  { key: 'bpReadings', table: 'clinic_bp_readings' },
  { key: 'sugarReadings', table: 'clinic_sugar_readings' },
  { key: 'appointments', table: 'clinic_appointments' },
  { key: 'expenses', table: 'clinic_expenses' },
  { key: 'dietTemplates', table: 'clinic_diet_templates' },
  { key: 'dietAssignments', table: 'clinic_diet_assignments' },
  { key: 'stockMovements', table: 'clinic_stock_movements' },
];
export const ALG_META_TABLE = 'clinic_meta';
export const ALG_META_ID = 'main';

/** One row in a Supabase clinic table: the full record as JSONB plus sync bookkeeping. */
export interface ALGRemoteRow { id: string; data: unknown; updated_at: string; deleted: boolean }

export interface ALGDirtyEntry { at: string; deleted: boolean }

/** One field of the clinic_meta row. Meta dirtiness is tracked per field (v2.2.18, A1/A2) so a counter bump can't wipe another device's settings. */
export type ALGMetaField = 'settings' | 'counters' | 'sugarSlots' | 'dashNote' | 'rxTemplates';

const ALG_META_FIELDS: readonly ALGMetaField[] = ['settings', 'counters', 'sugarSlots', 'dashNote', 'rxTemplates'];

/** Everything the sync engine remembers between runs. One localStorage entry. */
export interface ALGSyncState {
  /** Changed record ids per entity (a tombstone when the record was deleted locally). */
  dirty: Partial<Record<ALGSyncEntityKey, Record<string, ALGDirtyEntry>>>;
  /** Time of the last local change to clinic settings / counters (undefined = clean). */
  metaDirtyAt?: string;
  /** Per-field dirty stamps for the meta row (v2.2.18, A1/A2). metaDirtyAt is the aggregate (max) kept for compatibility. */
  metaDirty?: Partial<Record<ALGMetaField, string>>;
  /** Hash of each meta field as last seen in the cloud (B8): tells a real remote field change from a whole-row timestamp bump by another field. */
  metaSeen?: Partial<Record<ALGMetaField, string>>;
  /** updated_at of the version last pushed or pulled, per record (meta lives under key 'meta'). */
  seen: Partial<Record<ALGSyncEntityKey | 'meta', Record<string, string>>>;
  /** Per-table "pulled everything up to here" watermark (table name -> updated_at). */
  watermarks: Partial<Record<string, string>>;
  everSynced: boolean;
}

export const ALG_SYNC_STATE_KEY = 'nahClinicDirty_v1';

/** The single clinic_meta row: settings, counters and the small shared bits. */
export interface ALGMetaPayload {
  settings?: ALGDb['settings'];
  counters: ALGDb['counters'];
  sugarSlots: string[];
  dashNote?: ALGDashNote;
  /**
   * Saved prescription templates (v2.2.15). They ride in the meta row — like
   * the dashboard note — so no new Supabase table (and no new SQL for the
   * user to run) is needed. Last-write-wins for the whole list, same as the
   * other meta fields.
   */
  rxTemplates?: ALGRxTemplate[];
}

export function algMetaPayload(db: ALGDb): ALGMetaPayload {
  return { settings: db.settings, counters: db.counters, sugarSlots: db.sugarSlots, dashNote: db.dashNote, rxTemplates: db.rxTemplates };
}

export function algMetaFieldHash(v: unknown): string {
  const text = JSON.stringify(v) ?? 'undefined';
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `${text.length}:${h.toString(36)}`;
}
export function algMetaSeenOf(meta: Partial<ALGMetaPayload>): Partial<Record<ALGMetaField, string>> {
  const out: Partial<Record<ALGMetaField, string>> = {};
  for (const f of ALG_META_FIELDS) out[f] = algMetaFieldHash(meta[f]);
  return out;
}

export function algEmptySyncState(): ALGSyncState {
  return { dirty: {}, seen: {}, watermarks: {}, everSynced: false };
}

export function algLoadSyncState(storage: Storage = localStorage): ALGSyncState {
  try {
    const raw = storage.getItem(ALG_SYNC_STATE_KEY);
    if (!raw) return algEmptySyncState();
    const p = JSON.parse(raw) as Partial<ALGSyncState>;
    if (!p || typeof p !== 'object') return algEmptySyncState();
    return {
      dirty: p.dirty && typeof p.dirty === 'object' ? p.dirty : {},
      metaDirtyAt: typeof p.metaDirtyAt === 'string' ? p.metaDirtyAt : undefined,
      metaDirty: algParseMetaDirty(p.metaDirty),
      metaSeen: algParseMetaDirty(p.metaSeen),
      seen: p.seen && typeof p.seen === 'object' ? p.seen : {},
      watermarks: p.watermarks && typeof p.watermarks === 'object' ? p.watermarks : {},
      everSynced: p.everSynced === true,
    };
  } catch { return algEmptySyncState(); }
}

/** Parses the per-field meta dirty map from storage; anything malformed becomes an empty map (the aggregate metaDirtyAt still guards the fields — see algMetaFieldDirty). */
function algParseMetaDirty(v: unknown): Partial<Record<ALGMetaField, string>> | undefined {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Partial<Record<ALGMetaField, string>> = {};
  for (const f of ALG_META_FIELDS) {
    const at = (v as Record<string, unknown>)[f];
    if (typeof at === 'string') out[f] = at;
  }
  return out;
}

/**
 * True when the local copy of a meta field has an unpushed change. States
 * saved before per-field tracking (metaDirtyAt only, no metaDirty map)
 * conservatively count EVERY field as dirty — the old whole-meta behaviour.
 */
export function algMetaFieldDirty(state: ALGSyncState, field: ALGMetaField): boolean {
  if (state.metaDirty?.[field] !== undefined) return true;
  if (state.metaDirtyAt === undefined) return false;
  const fields = state.metaDirty ? Object.keys(state.metaDirty) : [];
  return fields.length === 0;
}

/** Saving sync state must never break the app: it can always be rebuilt by a full re-sync. */
export function algSaveSyncState(state: ALGSyncState, storage: Storage = localStorage): boolean {
  try { storage.setItem(ALG_SYNC_STATE_KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

export function algDirtyCount(state: ALGSyncState): number {
  const n = Object.values(state.dirty).reduce((s, m) => s + Object.keys(m ?? {}).length, 0);
  return n + (state.metaDirtyAt ? 1 : 0);
}

/**
 * Plain-word names for the sync categories (v2.2.30, item 6): the sync
 * detail popup groups pending items by these — never the raw table names
 * (clinic_patients etc.), which mean nothing to the user.
 */
export const ALG_SYNC_CATEGORY_LABELS: Record<ALGSyncEntityKey, string> = {
  patients: 'Patients',
  prescriptions: 'Prescriptions',
  medicines: 'Medicines',
  compounds: 'Combinations',
  visits: 'Visits',
  payments: 'Payments',
  notes: 'Notes',
  bpReadings: 'Blood pressure readings',
  sugarReadings: 'Sugar readings',
  appointments: 'Appointments',
  expenses: 'Expenses',
  dietTemplates: 'Diet templates',
  dietAssignments: 'Diet plans',
  stockMovements: 'Stock movements',
};

/** One pending category for the sync detail popup: plain label + item count. */
export interface ALGSyncPendingCategory { label: string; count: number }

/**
 * Pending items grouped by category (v2.2.30, item 6), in table order,
 * skipping empty categories. The meta row (settings/counters) counts as one
 * 'Settings' item when dirty — so the counts always sum to algDirtyCount.
 * Pure — unit-tested without a DOM.
 */
export function algPendingByCategory(state: ALGSyncState): ALGSyncPendingCategory[] {
  const out: ALGSyncPendingCategory[] = [];
  for (const { key } of ALG_SYNC_ENTITIES) {
    const n = Object.keys(state.dirty[key] ?? {}).length;
    if (n > 0) out.push({ label: ALG_SYNC_CATEGORY_LABELS[key], count: n });
  }
  if (state.metaDirtyAt) out.push({ label: 'Settings', count: 1 });
  return out;
}

/** Everything the sync detail popup shows, in plain words (v2.2.30, item 6). */
export interface ALGSyncPopupModel {
  /** One-line status in plain words, e.g. 'Waiting to sync' / 'Everything is synced'. */
  statusLine: string;
  /** Pending items grouped by category (empty when nothing is waiting). */
  categories: ALGSyncPendingCategory[];
  /** Total pending items (same number as the pill's 'N pending'). */
  total: number;
  /** ISO timestamp of the last successful sync, if any. */
  lastSync?: string;
  /** The last sync error in plain words, if the last attempt failed. */
  error?: string;
}

/**
 * Builds the sync detail popup's content from the sync UI state (v2.2.30,
 * item 6). Pure — unit-tested without a DOM. The status line is plain
 * words: what is happening right now, not a state code.
 */
export function algSyncPopupModel(ui: { state: string; pending: number; pendingByCategory?: ALGSyncPendingCategory[]; lastSync?: string; error?: string }): ALGSyncPopupModel {
  const statusLine =
    ui.state === 'syncing' ? 'Syncing now…' :
    ui.state === 'failed' ? 'Sync failed' :
    ui.state === 'offline' ? 'Offline — changes will sync when you are back online' :
    ui.state === 'notSynced' ? 'Not synced yet' :
    ui.pending > 0 ? 'Waiting to sync' : 'Everything is synced';
  return {
    statusLine,
    categories: (ui.pendingByCategory ?? []).filter(c => c.count > 0),
    total: ui.pending,
    ...(ui.lastSync ? { lastSync: ui.lastSync } : {}),
    ...(ui.error ? { error: ui.error } : {}),
  };
}

const nowIso = (): string => new Date().toISOString();
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Compare the db before and after a save and mark what changed. Added and
 * edited records are dirty; records that disappeared become tombstones
 * (deleted: true) so the cloud copy is removed too instead of coming back.
 */
export function algDiffDb(prev: ALGDb, next: ALGDb, now: string, state: ALGSyncState): ALGSyncState {
  const dirty: ALGSyncState['dirty'] = { ...state.dirty };
  for (const { key } of ALG_SYNC_ENTITIES) {
    const before = new Map((prev[key] as { id: string }[]).map(r => [r.id, r]));
    const after = new Map((next[key] as { id: string }[]).map(r => [r.id, r]));
    const mine: Record<string, ALGDirtyEntry> = { ...(dirty[key] ?? {}) };
    after.forEach((rec, id) => {
      const old = before.get(id);
      if (!old || JSON.stringify(old) !== JSON.stringify(rec)) mine[id] = { at: now, deleted: false };
    });
    before.forEach((_rec, id) => { if (!after.has(id)) mine[id] = { at: now, deleted: true }; });
    if (Object.keys(mine).length > 0) dirty[key] = mine; else delete dirty[key];
  }
  // v2.2.18 (A1/A2): meta dirtiness is tracked per field — a counter-only
  // change (registering a patient) must not stamp the SETTINGS dirty, or a
  // later push overwrites another device's settings with this device's
  // stale copy. metaDirtyAt stays the aggregate (max) for compatibility.
  const prevMeta = algMetaPayload(prev);
  const nextMeta = algMetaPayload(next);
  const metaDirty: NonNullable<ALGSyncState['metaDirty']> = { ...(state.metaDirty ?? {}) };
  for (const f of ALG_META_FIELDS) {
    if (JSON.stringify(prevMeta[f]) !== JSON.stringify(nextMeta[f])) metaDirty[f] = now;
  }
  const stamps = Object.values(metaDirty);
  const metaDirtyAt = stamps.length > 0
    ? stamps.reduce((a, b) => (a > b ? a : b))
    : state.metaDirtyAt; // legacy aggregate with no per-field map: keep it, or the meta row never pushes
  return { ...state, dirty, metaDirty, metaDirtyAt };
}

/** First sync: everything local is treated as a change so the whole db is pushed up. */
export function algMarkAllDirty(db: ALGDb, state: ALGSyncState, now: string): ALGSyncState {
  const dirty: ALGSyncState['dirty'] = { ...state.dirty };
  for (const { key } of ALG_SYNC_ENTITIES) {
    const mine: Record<string, ALGDirtyEntry> = { ...(dirty[key] ?? {}) };
    (db[key] as { id: string }[]).forEach(r => { mine[r.id] = { at: now, deleted: false }; });
    if (Object.keys(mine).length > 0) dirty[key] = mine;
  }
  const metaDirty: NonNullable<ALGSyncState['metaDirty']> = { ...(state.metaDirty ?? {}) };
  for (const f of ALG_META_FIELDS) metaDirty[f] = now;
  return { ...state, dirty, metaDirty, metaDirtyAt: now };
}

/** True when no patient, visit or other user-entered record exists yet — only the seeded medicines/templates. */
export function algIsFreshDb(db: ALGDb): boolean {
  // v2.2.13: combinations, user-added medicines, user-created diet templates,
  // saved settings and a dashboard note are user data too. A db holding only
  // a combination used to count as "fresh", so the first sync adopted the
  // cloud wholesale and deleted the combination.
  //
  // NOTE: seeded medicines cannot be recognised by id alone — installs from
  // before v2.2.18 seeded them with random m_ ids (only the top-up used
  // m-def- ids). A seeded remedy is recognised the same way the top-up
  // recognises one: its name is in the default list, and its user-editable
  // fields are still at their seed values (empty potency/category, Drops
  // form, active, no stock counted). Price variants are deliberately NOT
  // compared — the default rates changed between versions, so an old seed's
  // variants differ from today's and comparing them would wrongly call an
  // old fresh install "not fresh", making it push 1027 duplicate seed
  // medicines to the cloud instead of adopting. (A price-only edit to a
  // default remedy on a never-synced db is therefore still lost on adopt —
  // a known, narrow limitation.)
  const onlySeededMedicines = (db.medicines ?? []).every(algIsUntouchedDefaultMedicine);
  // v2.2.18 (D7): a deleted default remedy is invisible to the check above
  // (it only looks at records that are present), so adopt would resurrect
  // the deletion — every default name must still be there.
  const presentNames = new Set((db.medicines ?? []).map(m => String(m.name || '').trim().toLowerCase()));
  const allDefaultNamesPresent = ALG_DEFAULT_MEDICINE_NAMES.every(n => presentNames.has(n.trim().toLowerCase()));
  const onlyBuiltinTemplates = (db.dietTemplates ?? []).every(t => algIsUntouchedBuiltinTemplate(t));
  const allSeedTemplatesPresent = [...ALG_SEED_DIET_TEMPLATES.keys()]
    .every(id => (db.dietTemplates ?? []).some(t => t.id === id));
  // v2.2.15: the 102 seeded Dr. Masood HR combinations are seed data too —
  // a fresh install holds them and must still count as fresh, or the first
  // sync would push instead of adopting the cloud. A user-made combination
  // (no 'masood' source) still makes the db not fresh, as before.
  // v2.2.18 (D7): an HR price edit, rename or deactivation is user data too
  // (the old check only looked at source + empty components).
  const onlySeededCompounds = (db.compounds ?? []).every(c => algIsUntouchedHrCompound(c));
  const defaultSugarSlots = JSON.stringify(db.sugarSlots ?? []) === JSON.stringify(ALG_DEFAULT_SUGAR_SLOTS);
  const noSettings = db.settings === undefined || Object.keys(db.settings).length === 0;
  return db.patients.length === 0 && db.prescriptions.length === 0 && db.visits.length === 0
    && db.payments.length === 0 && db.notes.length === 0 && db.bpReadings.length === 0
    && db.sugarReadings.length === 0 && db.appointments.length === 0 && db.expenses.length === 0
    && db.dietAssignments.length === 0 && db.stockMovements.length === 0 && onlySeededCompounds
    && (db.rxTemplates ?? []).length === 0
    && onlySeededMedicines && allDefaultNamesPresent && onlyBuiltinTemplates && allSeedTemplatesPresent
    && defaultSugarSlots && noSettings && db.dashNote === undefined;
}

const ALG_DEFAULT_MEDICINE_NAME_SET = new Set(ALG_DEFAULT_MEDICINE_NAMES.map(n => n.trim().toLowerCase()));

/** A seeded default remedy, untouched by the user (see algIsFreshDb). */
function algIsUntouchedDefaultMedicine(m: ALGDb['medicines'][number]): boolean {
  return ALG_DEFAULT_MEDICINE_NAME_SET.has(String(m.name || '').trim().toLowerCase())
    && (m.potency ?? '') === '' && (m.category ?? '') === '' && m.active !== false
    && (m.stockQty || 0) === 0 && (m.reorderLevel || 0) === 0
    && (m.form === undefined || m.form === 'Drops'); // v2.2.18 (D7): a form-only edit is user data
}

/** Seed diet templates by id: their canonicalised content plus the seed updatedAt (see algIsUntouchedBuiltinTemplate). */
const ALG_SEED_DIET_TEMPLATES: ReadonlyMap<string, { content: unknown; updatedAt: string }> = new Map(
  algDefaultDietTemplates().map(t => [t.id, { content: algDietTemplateContent(t), updatedAt: t.updatedAt }]),
);

/**
 * A diet template's editable content, without the fields that differ between
 * identical copies: meal ids (a module counter, so each call to
 * algDefaultDietTemplates mints new ones) and createdAt/updatedAt.
 */
function algDietTemplateContent(t: ALGDietTemplate): unknown {
  return {
    category: t.category, title: t.title,
    meals: (t.meals ?? []).map(m => ({ name: m.name, time: m.time, items: m.items })),
    dos: t.dos, donts: t.donts, notes: t.notes,
  };
}

/**
 * A builtin diet template, untouched by the user (v2.2.18, D7): it must be
 * one of the seed templates, and either its content still matches the seed
 * or its updatedAt is still the seed's — a content mismatch with the seed
 * timestamp means the seed itself changed between versions (not a user
 * edit), while a changed timestamp with changed content is a real edit.
 * (The edit path preserves `builtin: true`, so the flag alone proves nothing.)
 */
function algIsUntouchedBuiltinTemplate(t: ALGDietTemplate): boolean {
  if (t.builtin !== true) return false;
  const seed = ALG_SEED_DIET_TEMPLATES.get(t.id);
  if (seed === undefined) return false;
  if (JSON.stringify(algDietTemplateContent(t)) === JSON.stringify(seed.content)) return true;
  return t.updatedAt === seed.updatedAt;
}

const ALG_HR_BY_ID = new Map(ALG_HR_COMBINATIONS.map(h => [`c-def-hr-${h.hr}`, h]));

/**
 * A seeded Dr. Masood HR combination, untouched by the user (v2.2.18, D7):
 * the catalogue name, price and active state must still match — a price
 * edit, rename or deactivation is user data. Matched by id first (a rename
 * keeps the id), falling back to the catalogue name.
 */
function algIsUntouchedHrCompound(c: ALGDb['compounds'][number]): boolean {
  if (c.source !== 'masood' || (c.components ?? []).length !== 0) return false;
  const h = ALG_HR_BY_ID.get(c.id)
    ?? ALG_HR_COMBINATIONS.find(x => x.name.trim().toLowerCase() === String(c.name || '').trim().toLowerCase());
  if (!h) return false;
  return c.name === h.name && c.active !== false && c.priceVariants?.[0]?.price === h.price;
}

/**
 * Rebase local changes made while a sync was in flight onto the merged db
 * the sync produced (v2.2.13 — the disappearing-combination fix).
 *
 * algSyncNow works on the db snapshot taken when the sync started. If the
 * user saves anything while the sync is running — easy on a slow connection,
 * because the first sync after an update pushes 1000+ top-up remedies — the
 * shell used to replace the working copy with the sync's merged db
 * wholesale, discarding the save AND its dirty entry, so the record vanished
 * without ever reaching the cloud. The fix: diff the start snapshot against
 * the current db, and re-apply exactly those changes on top of the merged db.
 * Local wins for anything changed during the sync — the same rule the pull
 * merge already uses for dirty records. Counters always take the maximum of
 * the merged and current values, so a counter advanced on another device is
 * never lost; settings / slots / note are taken from the current db only
 * when that field actually changed during the sync, so a newer remote
 * setting pulled down by this sync is kept.
 */
export function algRebaseDb(dbAtStart: ALGDb, currentDb: ALGDb, mergedDb: ALGDb): ALGDb {
  const changes = algDiffDb(dbAtStart, currentDb, '', algEmptySyncState());
  const metaPrev = algMetaPayload(dbAtStart);
  const metaCurr = algMetaPayload(currentDb);
  const metaChanged = changes.metaDirtyAt !== undefined;
  if (Object.keys(changes.dirty).length === 0 && !metaChanged) return mergedDb;
  let out: ALGDb = mergedDb;
  for (const { key } of ALG_SYNC_ENTITIES) {
    const mine = changes.dirty[key];
    if (!mine) continue;
    const list = [...(out[key] as { id: string }[])];
    const currentById = new Map((currentDb[key] as { id: string }[]).map(r => [r.id, r]));
    for (const [id, entry] of Object.entries(mine)) {
      const idx = list.findIndex(r => r.id === id);
      if (entry.deleted) { if (idx >= 0) list.splice(idx, 1); }
      else {
        const rec = currentById.get(id);
        if (!rec) continue;
        if (idx >= 0) list[idx] = rec; else list.push(rec);
      }
    }
    out = { ...out, [key]: list } as ALGDb;
  }
  if (metaChanged) {
    if (JSON.stringify(metaPrev.settings) !== JSON.stringify(metaCurr.settings)) out = { ...out, settings: metaCurr.settings };
    if (JSON.stringify(metaPrev.sugarSlots) !== JSON.stringify(metaCurr.sugarSlots)) out = { ...out, sugarSlots: metaCurr.sugarSlots };
    if (JSON.stringify(metaPrev.dashNote) !== JSON.stringify(metaCurr.dashNote)) out = { ...out, dashNote: metaCurr.dashNote };
    if (JSON.stringify(metaPrev.rxTemplates) !== JSON.stringify(metaCurr.rxTemplates)) out = { ...out, rxTemplates: metaCurr.rxTemplates ?? [] };
    out = { ...out, counters: algMergeCounters(out.counters, metaCurr.counters) };
  }
  return out;
}

/**
 * Merge the dirty set after a sync completes (v2.2.13). The sync's result
 * state was computed from the snapshot taken when the sync started, so it
 * knows nothing about saves made while the sync was running. Entries that
 * are new or changed relative to the start snapshot are carried over (they
 * still need pushing); entries identical to the start snapshot defer to the
 * sync's result (the sync pushed them, so they stay cleared). Same rule for
 * the meta dirty stamp.
 */
export function algMergeDirtyAfterSync(
  resultState: ALGSyncState, currentState: ALGSyncState, startState: ALGSyncState,
): ALGSyncState {
  const dirty: ALGSyncState['dirty'] = { ...resultState.dirty };
  for (const { key } of ALG_SYNC_ENTITIES) {
    const current = currentState.dirty[key];
    if (!current) continue;
    const start = startState.dirty[key] ?? {};
    const mine: Record<string, ALGDirtyEntry> = { ...(dirty[key] ?? {}) };
    for (const [id, entry] of Object.entries(current)) {
      const atStart = start[id];
      if (!atStart || atStart.at !== entry.at || atStart.deleted !== entry.deleted) mine[id] = entry;
    }
    if (Object.keys(mine).length > 0) dirty[key] = mine; else delete dirty[key];
  }
  const metaDirtyAt = currentState.metaDirtyAt !== startState.metaDirtyAt
    ? currentState.metaDirtyAt : resultState.metaDirtyAt;
  // Same rule per meta field (v2.2.18, A1/A2): a field changed during the
  // sync keeps the current stamp; otherwise the sync's result stands.
  const metaDirty: NonNullable<ALGSyncState['metaDirty']> = { ...(resultState.metaDirty ?? {}) };
  for (const f of ALG_META_FIELDS) {
    const cur = currentState.metaDirty?.[f];
    const atStart = startState.metaDirty?.[f];
    if (cur !== atStart) {
      if (cur !== undefined) metaDirty[f] = cur; else delete metaDirty[f];
    }
  }
  return { ...resultState, dirty, metaDirtyAt, metaDirty };
}

/** Counters always take the maximum, so NHC-/RX- numbers never repeat across devices. */
export function algMergeCounters(local: ALGDb['counters'], remote: unknown): ALGDb['counters'] {
  const out = { ...local };
  if (!isRecord(remote)) return out;
  (Object.keys(out) as (keyof typeof out)[]).forEach(k => {
    const v = remote[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(out[k], Math.floor(v));
  });
  return out;
}

/**
 * Merge one entity's pulled rows into the local list, last-write-wins by
 * updated_at. A remote row wins when it is newer than the version this device
 * last synced (`seen`); a row this device has never seen and never changed
 * wins when it is newer than the table watermark. Rows with data that is not
 * an object, or whose data id does not match the row id, are ignored.
 */
export function algMergeRemoteList<T extends { id: string }>(
  local: T[], rows: ALGRemoteRow[],
  seen: Record<string, string>, watermark: string | undefined,
  dirty: Record<string, ALGDirtyEntry>,
): { list: T[]; seen: Record<string, string>; conflicts: number } {
  const out = [...local];
  const nextSeen = { ...seen };
  let conflicts = 0;
  for (const row of rows) {
    // A tombstone carries no record (data is {}), so only live rows need a matching data id.
    if (!row.deleted && (!isRecord(row.data) || row.data.id !== row.id)) continue;
    const idx = out.findIndex(x => x.id === row.id);
    const seenAt = nextSeen[row.id];
    let remoteWins: boolean;
    // v2.2.18 (m4): a local unpushed change always wins over the remote row,
    // even when the remote row is newer than the last synced version — the
    // push (which runs before the pull) carries the local change up with a
    // push-time stamp, so the two sides converge on it. Checking `dirty`
    // only when no `seen` entry exists let a newer remote tombstone wipe a
    // local edit that had not pushed yet.
    if (idx < 0 && dirty[row.id]?.deleted) {
      // B8: a local tombstone must not be resurrected by an older cloud copy.
      // Only a cloud edit NEWER than the delete revives the record, and that
      // is a conflict the user is told about.
      remoteWins = !row.deleted && row.updated_at > dirty[row.id].at
        && (seenAt === undefined || row.updated_at > seenAt);
      if (remoteWins) conflicts++;
    }
    else if (idx < 0) remoteWins = !row.deleted && !dirty[row.id];
    else if (dirty[row.id]) remoteWins = false; // local change not pushed yet: keep it, push wins later
    else if (seenAt !== undefined) remoteWins = row.updated_at > seenAt;
    else if (watermark !== undefined) remoteWins = row.updated_at > watermark;
    else remoteWins = false; // never synced: keep local, the push overwrites the cloud copy
    if (!remoteWins) continue;
    nextSeen[row.id] = row.updated_at;
    if (row.deleted) { if (idx >= 0) out.splice(idx, 1); }
    else if (idx >= 0) out[idx] = row.data as T;
    else out.push(row.data as T);
  }
  return { list: out, seen: nextSeen, conflicts };
}

export type ALGPullData = Partial<Record<string, ALGRemoteRow[]>>;

const maxTs = (a: string | undefined, b: string | undefined): string | undefined =>
  !a ? b : !b ? a : a > b ? a : b;

/** Apply a full pull (all tables + meta) to the local db. Pure: no network, no storage writes. */
export function algApplyPull(db: ALGDb, pull: ALGPullData, state: ALGSyncState): { db: ALGDb; state: ALGSyncState; conflicts: number } {
  // v2.2.18 (m1): start from a shallow copy — the old code started from `db`
  // itself, so the normalize at the end mutated the caller's db in place
  // (reassigning its arrays) even when the pull was empty.
  let out: ALGDb = { ...db };
  let conflicts = 0;
  const seen: ALGSyncState['seen'] = { ...state.seen };
  const watermarks: ALGSyncState['watermarks'] = { ...state.watermarks };
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const rows = pull[table] ?? [];
    if (rows.length > 0) {
      const merged = algMergeRemoteList(
        out[key] as { id: string }[], rows,
        seen[key] ?? {}, watermarks[table], state.dirty[key] ?? {},
      );
      conflicts += merged.conflicts;
      out = { ...out, [key]: merged.list } as ALGDb;
      seen[key] = merged.seen;
      rows.forEach(r => { watermarks[table] = maxTs(watermarks[table], r.updated_at); });
    }
  }
  // Meta: counters always max-merge; settings/slots/note take the newer side.
  const metaRow = (pull[ALG_META_TABLE] ?? []).find(r => r.id === ALG_META_ID);
  if (metaRow && !metaRow.deleted && isRecord(metaRow.data)) {
    const remoteMeta = metaRow.data as Partial<ALGMetaPayload>;
    const seenMeta = seen.meta?.[ALG_META_ID];
    const localNewer = state.metaDirtyAt !== undefined && state.metaDirtyAt >= metaRow.updated_at;
    const remoteNewer = seenMeta === undefined ? !localNewer : metaRow.updated_at > seenMeta;
    const counters = algMergeCounters(out.counters, remoteMeta.counters);
    // v2.2.18 (A1/A2): each field is taken from the remote row only when
    // the local copy has no unpushed change for that field — a counter bump
    // on this device must never let a stale remote settings overwrite the
    // local edits, and two devices editing different fields must not lose
    // one side. (The push runs before the pull and merges fields the same
    // way, so in the normal flow the local dirty fields are already pushed;
    // this is the defense-in-depth for a pull that meets local changes.)
    const fieldRemoteWins = (field: ALGMetaField): boolean => {
      if (algMetaFieldDirty(state, field)) return false;
      if (seenMeta === undefined) return true; // never synced meta: a clean local field takes the remote value
      return metaRow.updated_at > seenMeta;
    };
    const settings = fieldRemoteWins('settings') && isRecord(remoteMeta.settings) ? remoteMeta.settings : out.settings;
    const sugarSlots = fieldRemoteWins('sugarSlots') && Array.isArray(remoteMeta.sugarSlots) ? remoteMeta.sugarSlots : out.sugarSlots;
    const dashNote = fieldRemoteWins('dashNote') ? remoteMeta.dashNote : out.dashNote;
    const rxTemplates = fieldRemoteWins('rxTemplates') && Array.isArray(remoteMeta.rxTemplates) ? remoteMeta.rxTemplates : out.rxTemplates;
    out = { ...out, counters, settings, sugarSlots, dashNote, rxTemplates };
    if (remoteNewer) seen.meta = { ...(seen.meta ?? {}), [ALG_META_ID]: metaRow.updated_at };
    watermarks[ALG_META_TABLE] = maxTs(watermarks[ALG_META_TABLE], metaRow.updated_at);
  }
  // v2.2.12: a pull must never resurrect old codes or drop the new defaults.
  // The cloud may hold rows saved by an older version (NAH/ codes, no top-up
  // remedies); normalize the merged db so the local copy always converges.
  algNormalizeLoadedDb(out);
  const metaSeen = metaRow && !metaRow.deleted && isRecord(metaRow.data)
    ? algMetaSeenOf(metaRow.data as Partial<ALGMetaPayload>) : state.metaSeen;
  return { db: out, state: { ...state, seen, watermarks, metaSeen }, conflicts };
}

/** Fresh device with cloud data: take the cloud wholesale (seeded medicines/templates are replaced, not duplicated). */
export function algAdoptRemote(db: ALGDb, pull: ALGPullData): { db: ALGDb; state: ALGSyncState } {
  let out: ALGDb = db;
  const seen: ALGSyncState['seen'] = {};
  const watermarks: ALGSyncState['watermarks'] = {};
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const rows = (pull[table] ?? []).filter(r => !r.deleted && isRecord(r.data) && r.data.id === r.id);
    out = { ...out, [key]: rows.map(r => r.data) } as ALGDb;
    const mine: Record<string, string> = {};
    rows.forEach(r => { mine[r.id] = r.updated_at; watermarks[table] = maxTs(watermarks[table], r.updated_at); });
    seen[key] = mine;
  }
  const metaRow = (pull[ALG_META_TABLE] ?? []).find(r => r.id === ALG_META_ID);
  if (metaRow && !metaRow.deleted && isRecord(metaRow.data)) {
    const m = metaRow.data as Partial<ALGMetaPayload>;
    out = {
      ...out,
      counters: algMergeCounters(out.counters, m.counters),
      settings: m.settings !== undefined ? m.settings : out.settings,
      sugarSlots: Array.isArray(m.sugarSlots) ? m.sugarSlots : out.sugarSlots,
      dashNote: m.dashNote,
      rxTemplates: Array.isArray(m.rxTemplates) ? m.rxTemplates : out.rxTemplates,
    };
    seen.meta = { [ALG_META_ID]: metaRow.updated_at };
    watermarks[ALG_META_TABLE] = maxTs(watermarks[ALG_META_TABLE], metaRow.updated_at);
  }
  // The fresh seed's code counters are meaningless now (the seed medicines
  // were just discarded): re-derive them from the adopted rows, so the
  // top-up below hands out the same codes the other device did (NAH-253+ for
  // the v2.2.10 remedies) instead of continuing after the seed's counter and
  // leaving a gap. The pull is complete (no watermark), and medicines /
  // combinations are never deleted, so the highest present code is always
  // the right base. Patient/RX counters still max-merge above.
  const maxCode = (list: { code?: string }[]): number => list.reduce((mx, r) => {
    const n = /^NAH[\/-](\d+)$/.exec(String(r.code || ''));
    return n ? Math.max(mx, parseInt(n[1], 10)) : mx;
  }, 0);
  out.counters = {
    ...out.counters,
    singleCode: Math.max(maxCode(out.medicines as { code?: string }[]), 100),
    comboCode: Math.max(maxCode(out.compounds as { code?: string }[]), 200),
  };
  // v2.2.12: the cloud may hold rows saved by an older version (NAH/ codes,
  // no top-up remedies) — an adopt used to take them wholesale, which is how
  // a phone ended up showing NAH/101 and only 152 medicines after a fresh
  // install + first sync. Normalize the adopted db before it becomes the
  // working copy.
  algNormalizeLoadedDb(out);
  const adoptMetaSeen = metaRow && !metaRow.deleted && isRecord(metaRow.data)
    ? algMetaSeenOf(metaRow.data as Partial<ALGMetaPayload>) : undefined;
  return { db: out, state: { dirty: {}, seen, watermarks, everSynced: true, metaSeen: adoptMetaSeen } };
}

/**
 * First sync when BOTH sides hold real data (G1, HIGH). The old code marked
 * everything local dirty and pushed, so a stale local copy overwrote newer
 * cloud records wholesale. Now the merge is per record by time:
 *  - a local record the cloud does not have is kept and pushed;
 *  - a cloud record this device does not have is taken;
 *  - both sides: a local change stamped AFTER the cloud row wins and pushes;
 *    anything else (older local change, or no recorded local change) takes
 *    the cloud version — an unrecorded local difference is treated as stale,
 *    never as a reason to overwrite the cloud;
 *  - a local delete newer than the cloud row pushes; an older delete loses
 *    to the newer cloud edit (counted as a conflict);
 *  - meta fields merge the same way per field; counters take the maximum.
 * Pure — the regression probe test drives this directly.
 */
export function algFirstSyncMerge(
  db: ALGDb, pull: ALGPullData, state: ALGSyncState, now: string,
): { db: ALGDb; state: ALGSyncState; conflicts: number } {
  let out: ALGDb = { ...db };
  let conflicts = 0;
  const dirty: ALGSyncState['dirty'] = {};
  const seen: ALGSyncState['seen'] = {};
  const watermarks: ALGSyncState['watermarks'] = {};
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const rows = (pull[table] ?? []).filter(r => typeof r.id === 'string' && typeof r.updated_at === 'string');
    const rowById = new Map(rows.map(r => [r.id, r]));
    const localList = [...(out[key] as { id: string }[])];
    const localById = new Map(localList.map(r => [r.id, r]));
    const mine: Record<string, ALGDirtyEntry> = {};
    const mySeen: Record<string, string> = {};
    rows.forEach(r => { watermarks[table] = maxTs(watermarks[table], r.updated_at); });
    // Local records: keep-and-push, or lose to a newer cloud version.
    const kept: { id: string }[] = [];
    for (const rec of localList) {
      const row = rowById.get(rec.id);
      const entry = state.dirty[key]?.[rec.id];
      if (!row) { kept.push(rec); mine[rec.id] = entry ?? { at: now, deleted: false }; continue; }
      mySeen[rec.id] = row.updated_at;
      const same = !row.deleted && isRecord(row.data) && JSON.stringify(row.data) === JSON.stringify(rec);
      if (same) { kept.push(rec); continue; }
      if (entry && entry.at > row.updated_at) { kept.push(rec); mine[rec.id] = entry; continue; }
      if (entry) conflicts++;
      if (!row.deleted && isRecord(row.data) && row.data.id === row.id) kept.push(row.data as { id: string });
    }
    // Local tombstones for records no longer present.
    for (const [id, entry] of Object.entries(state.dirty[key] ?? {})) {
      if (!entry.deleted || localById.has(id)) continue;
      const row = rowById.get(id);
      if (!row) { mine[id] = entry; continue; }
      mySeen[id] = row.updated_at;
      if (entry.at > row.updated_at) mine[id] = entry;
      else if (!row.deleted && isRecord(row.data) && row.data.id === row.id) {
        conflicts++;
        kept.push(row.data as { id: string });
      }
    }
    // Cloud-only records are taken.
    for (const row of rows) {
      if (localById.has(row.id) || mine[row.id]?.deleted) continue;
      if (kept.some(r => r.id === row.id)) continue;
      mySeen[row.id] = row.updated_at;
      if (!row.deleted && isRecord(row.data) && row.data.id === row.id) kept.push(row.data as { id: string });
    }
    out = { ...out, [key]: kept } as ALGDb;
    if (Object.keys(mine).length > 0) dirty[key] = mine;
    seen[key] = mySeen;
  }
  const metaRow = (pull[ALG_META_TABLE] ?? []).find(r => r.id === ALG_META_ID);
  let metaDirty: Partial<Record<ALGMetaField, string>> = {};
  if (metaRow && !metaRow.deleted && isRecord(metaRow.data)) {
    const remoteMeta = metaRow.data as Partial<ALGMetaPayload>;
    const localMeta = algMetaPayload(out);
    const pick = <T,>(field: ALGMetaField, local: T, remote: T | undefined, valid: (v: unknown) => boolean): T => {
      const stamp = state.metaDirty?.[field];
      if (remote === undefined || !valid(remote)) {
        if (stamp) metaDirty[field] = stamp;
        return local;
      }
      if (stamp && stamp > metaRow.updated_at) { metaDirty[field] = stamp; return local; }
      if (stamp && JSON.stringify(local) !== JSON.stringify(remote)) conflicts++;
      return remote;
    };
    out = {
      ...out,
      settings: pick('settings', localMeta.settings, remoteMeta.settings, isRecord),
      counters: algMergeCounters(out.counters, remoteMeta.counters),
      sugarSlots: pick('sugarSlots', localMeta.sugarSlots, remoteMeta.sugarSlots, Array.isArray),
      dashNote: pick('dashNote', localMeta.dashNote, remoteMeta.dashNote, v => v === undefined || isRecord(v)),
      rxTemplates: pick('rxTemplates', localMeta.rxTemplates ?? [], remoteMeta.rxTemplates, Array.isArray),
    };
    seen.meta = { [ALG_META_ID]: metaRow.updated_at };
    watermarks[ALG_META_TABLE] = maxTs(watermarks[ALG_META_TABLE], metaRow.updated_at);
  } else {
    metaDirty = { ...(state.metaDirty ?? {}) };
    for (const f of ALG_META_FIELDS) if (!metaDirty[f]) metaDirty[f] = now;
  }
  const stamps = Object.values(metaDirty);
  algNormalizeLoadedDb(out);
  return {
    db: out, conflicts,
    state: {
      dirty, seen, watermarks, everSynced: true,
      metaSeen: metaRow && !metaRow.deleted && isRecord(metaRow.data)
        ? algMetaSeenOf(metaRow.data as Partial<ALGMetaPayload>) : undefined,
      metaDirty, metaDirtyAt: stamps.length ? stamps.reduce((a, b) => (a > b ? a : b)) : undefined,
    },
  };
}

/**
 * B8 conflict detection for a regular sync, run BEFORE pushing: a cloud row
 * that changed after this device's unpushed edit to the same record (and is
 * not the version this device last saw) wins, the local edit is dropped, and
 * the conflict is counted so the user is told. Without this, push-time
 * stamping silently overwrote the other device's newer edit.
 * Returns the state with conflicted dirty entries removed, plus the count.
 */
export function algResolveSyncConflicts(
  db: ALGDb, pull: ALGPullData, state: ALGSyncState,
): { state: ALGSyncState; conflicts: number } {
  let conflicts = 0;
  const dirty: ALGSyncState['dirty'] = { ...state.dirty };
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const mine = { ...(dirty[key] ?? {}) };
    if (Object.keys(mine).length === 0) continue;
    const localById = new Map((db[key] as { id: string }[]).map(r => [r.id, r]));
    for (const row of pull[table] ?? []) {
      const entry = mine[row.id];
      if (!entry) continue;
      const seenAt = state.seen[key]?.[row.id];
      if (seenAt !== undefined && row.updated_at <= seenAt) continue; // our own last version
      if (row.updated_at <= entry.at) continue; // cloud change is older than our edit
      const local = localById.get(row.id);
      const same = !entry.deleted && !row.deleted && isRecord(row.data)
        && local !== undefined && JSON.stringify(row.data) === JSON.stringify(local);
      if (same) continue;
      delete mine[row.id];
      conflicts++;
    }
    if (Object.keys(mine).length > 0) dirty[key] = mine; else delete dirty[key];
  }
  // Meta fields: a cloud meta row newer than a field's local stamp wins that field.
  const metaRow = (pull[ALG_META_TABLE] ?? []).find(r => r.id === ALG_META_ID);
  let metaDirty = state.metaDirty;
  let metaDirtyAt = state.metaDirtyAt;
  if (metaRow && !metaRow.deleted && isRecord(metaRow.data) && metaDirty) {
    const seenMeta = state.seen.meta?.[ALG_META_ID];
    if (seenMeta === undefined || metaRow.updated_at > seenMeta) {
      const next = { ...metaDirty };
      const remoteMeta = metaRow.data as Partial<ALGMetaPayload>;
      const localMeta = algMetaPayload(db);
      for (const f of ALG_META_FIELDS) {
        const stamp = next[f];
        if (!stamp || metaRow.updated_at <= stamp) continue;
        if (remoteMeta[f] === undefined) continue; // absent field has no opinion
        // The meta row timestamp bumps when ANY field changes; only a field
        // whose cloud value actually changed since we last saw it conflicts.
        const seenHash = state.metaSeen?.[f];
        if (seenHash !== undefined && algMetaFieldHash(remoteMeta[f]) === seenHash) continue;
        if (JSON.stringify(localMeta[f]) !== JSON.stringify(remoteMeta[f])) {
          delete next[f]; conflicts++;
        }
      }
      metaDirty = next;
      const stamps = Object.values(next);
      metaDirtyAt = stamps.length ? stamps.reduce((a, b) => (a > b ? a : b)) : undefined;
    }
  }
  return { state: { ...state, dirty, metaDirty, metaDirtyAt }, conflicts };
}

export function algCountPullRows(pull: ALGPullData): number {
  return Object.values(pull).reduce((s, rows) => s + (rows?.length ?? 0), 0);
}

// ------------------------------------------------------------------ network

const PAGE = 1000;

async function algPullTable(client: SupabaseClient, table: string, watermark: string | undefined): Promise<ALGRemoteRow[]> {
  const rows: ALGRemoteRow[] = [];
  let from = 0;
  for (;;) {
    let q = client.from(table).select('id,data,updated_at,deleted').order('updated_at', { ascending: true }).order('id', { ascending: true });
    // gte (not gt): a row stamped exactly at the watermark is re-fetched and
    // the merge ignores it, so nothing is ever missed on a timestamp tie.
    if (watermark) q = q.gte('updated_at', watermark);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = ((data ?? []) as ALGRemoteRow[]).filter(r =>
      r && typeof r.id === 'string' && typeof r.updated_at === 'string' && typeof r.deleted === 'boolean');
    rows.push(...page);
    if (page.length < PAGE) break;
    from += PAGE;
  }
  return rows;
}

async function algPullAll(client: SupabaseClient, watermarks: Partial<Record<string, string>>): Promise<ALGPullData> {
  // D19: tables pull in parallel — they are independent reads.
  const tables = [...ALG_SYNC_ENTITIES.map(e => e.table), ALG_META_TABLE];
  const results = await Promise.all(tables.map(t => algPullTable(client, t, watermarks[t])));
  const pull: ALGPullData = {};
  tables.forEach((t, i) => { pull[t] = results[i]; });
  return pull;
}

interface ALGPushedEntry { at: string; pushedAt: string }

interface ALGPushed {
  entries: Partial<Record<ALGSyncEntityKey, Record<string, ALGPushedEntry>>>; // entity -> id -> { edit time, pushed updated_at }
  /** The pre-push metaDirtyAt (identifies what was pushed, for clearing the dirty stamps). */
  metaAt?: string;
  /** The updated_at the meta row was pushed with (for seen/watermark). */
  metaPushedAt?: string;
  /** The per-field meta stamps as of push start (for clearing them afterwards). */
  metaFields?: Partial<Record<ALGMetaField, string>>;
  metaPayload?: ALGMetaPayload;
  count: number;
}

async function algPush(client: SupabaseClient, db: ALGDb, state: ALGSyncState): Promise<ALGPushed> {
  const entries: ALGPushed['entries'] = {};
  let count = 0;
  // C1: every row is stamped with the PUSH time (never the stale edit time).
  // A device that edited a record offline at T1 and pushes after another
  // device synced the same record at T2 used to upsert the T1 stamp — the
  // other device's pull watermark (T2) then skipped the row forever, so the
  // two devices diverged silently and the T2 edit was lost. max(now, e.at)
  // also guards against a device clock set in the past.
  const pushNow = nowIso();
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const dirty = state.dirty[key];
    if (!dirty || Object.keys(dirty).length === 0) continue;
    const mine: Record<string, ALGPushedEntry> = {};
    const byId = new Map((db[key] as { id: string }[]).map(r => [r.id, r]));
    const rows = Object.entries(dirty).map(([id, e]) => {
      const rec = byId.get(id);
      const pushedAt = e.at > pushNow ? e.at : pushNow;
      mine[id] = { at: e.at, pushedAt };
      // A tombstone still needs a data value (the column is NOT NULL); {} is never read back.
      return { id, data: rec ?? {}, updated_at: pushedAt, deleted: e.deleted || !rec };
    });
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await client.from(table).upsert(rows.slice(i, i + 100), { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    entries[key] = mine;
    count += rows.length;
  }
  let metaAt: string | undefined;
  let metaPushedAt: string | undefined;
  let metaFields: Partial<Record<ALGMetaField, string>> | undefined;
  let metaPayload: ALGMetaPayload | undefined;
  if (state.metaDirtyAt) {
    // A1/A2: the meta row is merged field-by-field with the current remote
    // row before pushing. A field this device changed goes up as-is; a field
    // it did not touch takes the remote value — so a counter bump here
    // cannot overwrite another device's settings with this device's stale
    // copy, and two devices editing different fields offline both survive.
    // (The single JSONB row cannot be pushed per-field, so the merge happens
    // here, read-modify-write, instead of a blind whole-row overwrite.)
    // A remote field that is absent (an older payload) counts as "no
    // opinion" — the local value is kept, so an old cloud row can never
    // delete a field this device holds.
    const remoteRows = await algPullTable(client, ALG_META_TABLE, undefined);
    const remoteRow = remoteRows.find(r => r.id === ALG_META_ID && !r.deleted && isRecord(r.data));
    const remoteMeta = (remoteRow?.data ?? {}) as Partial<ALGMetaPayload>;
    const localMeta = algMetaPayload(db);
    const payload: ALGMetaPayload = {
      settings: algMetaFieldDirty(state, 'settings') || remoteMeta.settings === undefined ? localMeta.settings : remoteMeta.settings,
      counters: algMergeCounters(localMeta.counters, remoteMeta.counters),
      sugarSlots: algMetaFieldDirty(state, 'sugarSlots') || !Array.isArray(remoteMeta.sugarSlots) ? localMeta.sugarSlots : remoteMeta.sugarSlots,
      dashNote: algMetaFieldDirty(state, 'dashNote') || remoteMeta.dashNote === undefined ? localMeta.dashNote : remoteMeta.dashNote,
      rxTemplates: algMetaFieldDirty(state, 'rxTemplates') || !Array.isArray(remoteMeta.rxTemplates) ? localMeta.rxTemplates : remoteMeta.rxTemplates,
    };
    metaPushedAt = state.metaDirtyAt > pushNow ? state.metaDirtyAt : pushNow;
    const { error } = await client.from(ALG_META_TABLE).upsert(
      [{ id: ALG_META_ID, data: payload, updated_at: metaPushedAt, deleted: false }],
      { onConflict: 'id' },
    );
    if (error) throw new Error(error.message);
    metaAt = state.metaDirtyAt;
    metaPayload = payload;
    metaFields = { ...(state.metaDirty ?? {}) };
    count += 1;
  }
  return { entries, metaAt, metaPushedAt, metaFields, metaPayload, count };
}

/** After a successful push: clear what was pushed and remember the versions now in the cloud. */
function algAfterPush(state: ALGSyncState, pushed: ALGPushed): ALGSyncState {
  const dirty: ALGSyncState['dirty'] = { ...state.dirty };
  const seen: ALGSyncState['seen'] = { ...state.seen };
  const watermarks: ALGSyncState['watermarks'] = { ...state.watermarks };
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const mine = pushed.entries[key];
    if (!mine) continue;
    const rest: Record<string, ALGDirtyEntry> = { ...(dirty[key] ?? {}) };
    const s: Record<string, string> = { ...(seen[key] ?? {}) };
    Object.entries(mine).forEach(([id, entry]) => {
      // Only clear a dirty entry that has not changed again since the push.
      if (rest[id]?.at === entry.at) delete rest[id];
      // `seen` records the timestamp now in the cloud (the push time, C1),
      // not the original edit time — the next pull must compare against it.
      s[id] = entry.pushedAt;
      watermarks[table] = maxTs(watermarks[table], entry.pushedAt);
    });
    if (Object.keys(rest).length > 0) dirty[key] = rest; else delete dirty[key];
    seen[key] = s;
  }
  let metaDirtyAt = state.metaDirtyAt;
  let metaDirty = state.metaDirty;
  if (pushed.metaAt !== undefined) {
    if (metaDirtyAt === pushed.metaAt) metaDirtyAt = undefined;
    if (pushed.metaFields) {
      const next = { ...(state.metaDirty ?? {}) };
      let changed = false;
      for (const [f, at] of Object.entries(pushed.metaFields)) {
        if (next[f as ALGMetaField] === at) { delete next[f as ALGMetaField]; changed = true; }
      }
      if (changed) metaDirty = next;
    }
    // If any field stamp survived (re-dirtied during the push), the
    // aggregate must stay set — otherwise the field would never push.
    if (metaDirtyAt === undefined && metaDirty && Object.keys(metaDirty).length > 0) {
      metaDirtyAt = Object.values(metaDirty).reduce((a, b) => (a > b ? a : b));
    }
    // NOTE (A2): seen.meta and the meta watermark are deliberately NOT
    // advanced here. The push merged this device's dirty fields with the
    // remote row's clean ones, so the row now in the cloud holds values
    // this device does not have yet (e.g. the other device's settings).
    // The pull that follows this push fetches that merged row and applies
    // its clean fields to the local db, advancing seen/watermark then.
    // Advancing them here would make the pull skip the merged row and
    // leave this device showing stale settings until some later push.
  }
  return { ...state, dirty, metaDirtyAt, metaDirty, seen, watermarks, metaSeen: pushed.metaPayload ? algMetaSeenOf(pushed.metaPayload) : state.metaSeen };
}

/**
 * After a pull/adopt + normalize, the records the normalize step changed
 * (old NAH/ codes rewritten, missing default remedies added) must reach the
 * cloud — otherwise the cloud keeps serving the old codes to the other
 * device. Compare the final db against the pulled rows: the merge copies
 * pulled rows verbatim, so a record whose final content differs from its
 * pulled row was changed by normalize; and on a FULL pull (adopt) a default
 * remedy absent from the pull was added by the top-up. Both are marked dirty
 * for the next push. On an incremental pull (merge) the absence rule is
 * skipped — most records are simply not in the pull.
 */
function algMarkNormalizeChangesDirty(
  finalDb: ALGDb, pull: ALGPullData, state: ALGSyncState, now: string, fullPull: boolean,
  preSyncDb?: ALGDb,
): ALGSyncState {
  const dirty: ALGSyncState['dirty'] = { ...state.dirty };
  const defaultNames = new Set(ALG_DEFAULT_MEDICINE_NAMES.map(n => n.trim().toLowerCase()));
  for (const { key, table } of ALG_SYNC_ENTITIES) {
    const pulled = new Map((pull[table] ?? []).filter(r => !r.deleted).map(r => [r.id, r.data]));
    const before = preSyncDb ? new Map((preSyncDb[key] as { id: string }[]).map(r => [r.id, r])) : undefined;
    const mine: Record<string, ALGDirtyEntry> = { ...(dirty[key] ?? {}) };
    for (const rec of (finalDb[key] as { id: string }[])) {
      if (pulled.has(rec.id)) {
        if (JSON.stringify(pulled.get(rec.id)) !== JSON.stringify(rec)) mine[rec.id] = { at: now, deleted: false };
      } else if (fullPull && key === 'medicines'
        && defaultNames.has(String((rec as { name?: string }).name || '').trim().toLowerCase())) {
        mine[rec.id] = { at: now, deleted: false };
      } else if (fullPull && key === 'compounds'
        && (rec as { source?: string }).source === 'masood') {
        // v2.2.15: a seeded HR combination the adopt top-up added (the cloud
        // predates v2.2.15) must be pushed up, or the other device never sees it.
        mine[rec.id] = { at: now, deleted: false };
      } else if (before) {
        // v2.2.18 (D1): a record the pull did not touch but normalize
        // changed — a duplicate code repaired, a top-up addition on a merge
        // — must reach the cloud too, or the local repair never converges
        // and the cloud keeps serving the duplicate code. (Unchanged
        // records compare equal to their pre-sync version and stay clean.)
        const prev = before.get(rec.id);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(rec)) mine[rec.id] = { at: now, deleted: false };
      }
    }
    if (Object.keys(mine).length > 0) dirty[key] = mine; else delete dirty[key];
  }
  // The top-up bumps the single-code counter; the meta row must carry it up.
  const metaRow = (pull[ALG_META_TABLE] ?? []).find(r => r.id === ALG_META_ID);
  const remoteCounters = isRecord(metaRow?.data) ? (metaRow.data as Partial<ALGMetaPayload>).counters : undefined;
  if (remoteCounters && JSON.stringify(remoteCounters) !== JSON.stringify(finalDb.counters)) {
    // v2.2.18 (A1): only the counters field is dirty — stamping the whole
    // meta row would let this counter bump wipe another device's settings.
    const metaDirty = { ...(state.metaDirty ?? {}), counters: now };
    const stamps = Object.values(metaDirty);
    return { ...state, dirty, metaDirty, metaDirtyAt: stamps.reduce((a, b) => (a > b ? a : b)) };
  }
  return { ...state, dirty };
}

export interface ALGSyncResult { db: ALGDb; state: ALGSyncState; pushed: number; pulled: number; adopted: boolean; conflicts: number }

/**
 * Backoff delay for the Nth consecutive failed sync (0-based): 5s, 10s,
 * 20s, 40s, then 60s forever (v2.2.18, A5 — a failed sync retries on its own
 * instead of sitting on "Sync failed" until the user happens to save).
 */
export function algSyncRetryDelay(attempt: number): number {
  return Math.min(5000 * 2 ** Math.max(0, attempt), 60000);
}

/**
 * One full sync: push local changes, then pull newer rows and merge.
 * First sync is special: with an empty cloud everything local is pushed up;
 * a fresh device with cloud data adopts the cloud wholesale; when both sides
 * have real data, everything is pushed and then merged by updated_at.
 * On ANY failure this throws and the caller keeps the local db untouched —
 * the dirty set is only cleared for rows the cloud confirmed.
 *
 * v2.2.18 (D5): this function does NOT persist the sync state itself. The
 * caller saves the merged db FIRST and only then persists the returned
 * state — persisting advanced watermarks before the db save could lose the
 * pulled changes for good if that save failed (quota-full).
 */
export async function algSyncNow(client: SupabaseClient, db: ALGDb, state: ALGSyncState): Promise<ALGSyncResult> {
  let working = state;
  if (!working.everSynced) {
    const firstPull = await algPullAll(client, {});
    const cloudEmpty = algCountPullRows(firstPull) === 0;
    if (cloudEmpty) {
      working = algMarkAllDirty(db, working, nowIso());
      const pushed = await algPush(client, db, working);
      working = { ...algAfterPush(working, pushed), everSynced: true };
      return { db, state: working, pushed: pushed.count, pulled: 0, adopted: false, conflicts: 0 };
    }
    if (algIsFreshDb(db)) {
      const adopted = algAdoptRemote(db, firstPull);
      // The adopt-normalize changed records (rewritten codes, topped-up
      // remedies) must be pushed up so the cloud converges too.
      const marked = algMarkNormalizeChangesDirty(adopted.db, firstPull, adopted.state, nowIso(), true, db);
      return { db: adopted.db, state: marked, pushed: 0, pulled: algCountPullRows(firstPull), adopted: true, conflicts: 0 };
    }
    // G1: both sides have data — merge by updated_at; never mark-all-dirty.
    const first = algFirstSyncMerge(db, firstPull, working, nowIso());
    const pushedFirst = await algPush(client, first.db, first.state);
    working = { ...algAfterPush(first.state, pushedFirst), everSynced: true };
    const pullFirst = await algPullAll(client, working.watermarks);
    const mergedFirst = algApplyPull(first.db, pullFirst, working);
    working = { ...mergedFirst.state, everSynced: true };
    working = algMarkNormalizeChangesDirty(mergedFirst.db, pullFirst, working, nowIso(), false, first.db);
    return {
      db: mergedFirst.db, state: working, pushed: pushedFirst.count,
      pulled: algCountPullRows(firstPull) + algCountPullRows(pullFirst),
      adopted: false, conflicts: first.conflicts + mergedFirst.conflicts,
    };
  }
  // B8: pull first and resolve conflicts against unpushed local edits, so a
  // newer cloud edit is never silently overwritten by push-time stamping.
  const prePull = await algPullAll(client, working.watermarks);
  const resolved = algResolveSyncConflicts(db, prePull, working);
  working = resolved.state;
  const preMerged = algApplyPull(db, prePull, working);
  working = { ...preMerged.state, everSynced: true };
  const pushed = await algPush(client, preMerged.db, working);
  working = algAfterPush(working, pushed);
  const pull = await algPullAll(client, working.watermarks);
  const merged = algApplyPull(preMerged.db, pull, working);
  working = { ...merged.state, everSynced: true };
  // Records the merge-normalize changed (e.g. a stale NAH/ code the pull
  // resurrected, or a duplicate code the repair reassigned) are pushed up on
  // the next sync so the cloud converges.
  working = algMarkNormalizeChangesDirty(merged.db, pull, working, nowIso(), false, db);
  return {
    db: merged.db, state: working, pushed: pushed.count,
    pulled: algCountPullRows(prePull) + algCountPullRows(pull),
    adopted: false, conflicts: resolved.conflicts + preMerged.conflicts + merged.conflicts,
  };
}
