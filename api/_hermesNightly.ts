import { zonedParts } from '../src/lib/householdDates.js';
import { dbGet, dbGetHouseholdMembersByHouseholdId } from './_db.js';
import { applyHermesAction, type ApplyDeps } from './_hermesApply.js';
import {
  dbFamilyDataUpsertItem,
  dbGetHermesCircuit,
  dbGetHermesRun,
  dbGetHermesSettings,
  dbGetHermesSourceCursor,
  dbGetHouseholdMemberSettings,
  dbListActedHermesObservationIds,
  dbPurgeHermesObservationRaw,
  dbUpsertHermesCircuit,
  dbUpsertHermesDigest,
  dbUpsertHermesRun,
  dbUpsertHermesSource,
  dbUpsertHermesSourceCursor,
} from './_hermesDb.js';
import { buildMemberDigest } from './_hermesDigest.js';
import { extractHermesActions, type ExtractDeps, type ExtractedCandidate } from './_hermesExtract.js';
import {
  HERMES_HOUSEHOLD_DEFAULTS,
  HERMES_MEMBER_DEFAULTS,
  defaultMorningPush,
  resolveHermesTimezone,
  type HermesHouseholdSettings,
  type HermesMemberSettings,
  type HouseholdRole,
} from './_hermesSettings.js';
import type {
  HermesActionRow,
  HermesMemberSettingsRow,
  HermesObservationRow,
  HermesSettingsRow,
} from './_hermesTypes.js';
import {
  SOURCE_PLUGINS,
  ingestObservation,
  type DailyBrainSummary,
  type SourcePlugin,
} from './_sources/index.js';
import type { IngestDeps } from './_sources/ingest.js';
import { logError, logSwallowed, logWarn, swallow } from './_log.js';
import { CIRCUIT_OPEN_MS } from './_router/index.js';

const DEFAULT_SOURCE_BUDGET_MS = 2_000;

const ROUTE = 'hermes-nightly';

export interface NightlyPassResult {
  householdId: string;
  localDay: string;
  status: 'ok' | 'partial' | 'paused' | 'skipped' | 'error';
  skippedReason?: 'already_ran' | 'leased' | 'quiet';
  observationsIngested: number;
  actionsCreated: number;
  digestsCreated: number;
}

export interface NightlyDeps {
  getSettings?: (householdId: string) => Promise<HermesSettingsRow | null>;
  getMemberSettings?: (householdId: string) => Promise<HermesMemberSettingsRow[]>;
  getMembers?: (householdId: string) => Promise<Array<{ id: string; name: string; role: string }>>;
  getRun?: typeof dbGetHermesRun;
  upsertRun?: typeof dbUpsertHermesRun;
  upsertSource?: typeof dbUpsertHermesSource;
  upsertDigest?: typeof dbUpsertHermesDigest;
  plugins?: readonly SourcePlugin[];
  getCursor?: typeof dbGetHermesSourceCursor;
  upsertCursor?: typeof dbUpsertHermesSourceCursor;
  getSourceCircuit?: typeof dbGetHermesCircuit;
  upsertSourceCircuit?: typeof dbUpsertHermesCircuit;
  listActedObservationIds?: typeof dbListActedHermesObservationIds;
  ingestDeps?: IngestDeps;
  extractDeps?: ExtractDeps;
  applyDeps?: ApplyDeps;
  now?: () => number;
}

export function orderHouseholdsForNightlyPass(
  householdIds: readonly string[],
  resumeFirstIds: readonly string[],
): string[] {
  const priority = new Set(resumeFirstIds);
  const first: string[] = [];
  const rest: string[] = [];
  for (const id of householdIds) {
    if (priority.has(id)) first.push(id);
    else rest.push(id);
  }
  return [...first, ...rest];
}

function toHouseholdSettings(row: HermesSettingsRow | null): HermesHouseholdSettings {
  if (!row) return { ...HERMES_HOUSEHOLD_DEFAULTS };
  return {
    timezone: row.timezone,
    passCadence: row.pass_cadence,
    autonomy: row.autonomy,
    minorsCloud: row.minors_cloud,
    sharedListsFromPrivateSources: row.shared_lists_from_private_sources,
    localModelEnabled: row.local_model_enabled,
    dailyTokenCap: row.daily_token_cap,
  };
}

function toMemberSettings(
  row: HermesMemberSettingsRow | undefined,
  role: string,
): HermesMemberSettings {
  if (!row) {
    return {
      ...HERMES_MEMBER_DEFAULTS,
      morningPush: defaultMorningPush(role as HouseholdRole),
    };
  }
  return {
    emailVisibility: row.email_visibility,
    morningPush: row.morning_push,
    morningPushLocalTime: row.morning_push_local_time,
    privateMode: row.private_mode,
    onDeviceUnsure: row.on_device_unsure,
    rawEmailRetention: row.raw_email_retention,
    ownPageAccess: row.own_page_access,
  };
}

/** How long an item that a pass could not finish is tried again. */
const RETRY_WINDOW_MS = 3 * 24 * 3_600_000;

/** An alert whose task is already done does not need to come back. An open one is matched when it is applied. */
async function withoutFinishedHaTasks(
  observations: HermesObservationRow[],
  householdId: string,
  getKey: (key: string, householdId: string) => Promise<unknown>,
): Promise<HermesObservationRow[]> {
  if (!observations.some((o) => o.source_key === 'ha')) return observations;
  try {
    const tasks = await getKey('household_tasks', householdId);
    if (!Array.isArray(tasks)) return observations;
    const textOf = (task: unknown) => String((task as { text?: unknown })?.text ?? '').trim().toLowerCase();
    const isDone = (task: unknown) => (task as { completed?: unknown })?.completed === true;
    const open = new Set(tasks.filter((task) => !isDone(task)).map(textOf));
    const done = new Set(tasks.filter(isDone).map(textOf).filter((text) => !open.has(text)));
    return observations.filter((o) => o.source_key !== 'ha' || !done.has((o.title ?? '').trim().toLowerCase()));
  } catch (error) {
    logSwallowed(ROUTE, 'readHaTasks', error, { householdId });
    return observations;
  }
}

export async function runHermesNightlyPass(
  householdId: string,
  opts: {
    dailyBrain?: DailyBrainSummary | { error: string };
    timeBudgetMs?: number;
    leaseOwner?: string;
  } = {},
  deps: NightlyDeps = {},
): Promise<NightlyPassResult> {
  const nowFn = deps.now ?? Date.now;
  const startMs = nowFn();
  const timeBudgetMs = opts.timeBudgetMs ?? 10_000;
  const deadline = startMs + timeBudgetMs;

  const getSettings = deps.getSettings ?? dbGetHermesSettings;
  const getMemberSettings = deps.getMemberSettings ?? dbGetHouseholdMemberSettings;
  const getMembers = deps.getMembers ?? dbGetHouseholdMembersByHouseholdId;
  const getRun = deps.getRun ?? dbGetHermesRun;
  const upsertRun = deps.upsertRun ?? dbUpsertHermesRun;
  const upsertSource = deps.upsertSource ?? dbUpsertHermesSource;
  const upsertDigest = deps.upsertDigest ?? dbUpsertHermesDigest;
  const plugins = deps.plugins ?? SOURCE_PLUGINS;
  const getCursor = deps.getCursor ?? dbGetHermesSourceCursor;
  const upsertCursor = deps.upsertCursor ?? dbUpsertHermesSourceCursor;
  const getSourceCircuit = deps.getSourceCircuit ?? dbGetHermesCircuit;
  const listActedObservationIds = deps.listActedObservationIds ?? dbListActedHermesObservationIds;
  const upsertSourceCircuit = deps.upsertSourceCircuit ?? dbUpsertHermesCircuit;

  const settingsRow = await getSettings(householdId);
  const householdSettings = toHouseholdSettings(settingsRow);
  const tz = resolveHermesTimezone(householdSettings.timezone, null);
  const p = zonedParts(startMs, tz);
  const localDay = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;

  if (householdSettings.autonomy === 'quiet') {
    return {
      householdId,
      localDay,
      status: 'skipped',
      skippedReason: 'quiet',
      observationsIngested: 0,
      actionsCreated: 0,
      digestsCreated: 0,
    };
  }

  const existingRun = await getRun(householdId, localDay);
  if (existingRun) {
    if (existingRun.status === 'ok' || existingRun.status === 'paused') {
      return {
        householdId,
        localDay,
        status: 'skipped',
        skippedReason: 'already_ran',
        observationsIngested: 0,
        actionsCreated: 0,
        digestsCreated: 0,
      };
    }
    if (existingRun.lease_expires_at && Date.parse(existingRun.lease_expires_at) > startMs) {
      return {
        householdId,
        localDay,
        status: 'skipped',
        skippedReason: 'leased',
        observationsIngested: 0,
        actionsCreated: 0,
        digestsCreated: 0,
      };
    }
  }

  const run = await upsertRun({
    household_id: householdId,
    local_day: localDay,
    status: 'running',
    finished_at: null,
    lease_owner: opts.leaseOwner ?? 'finance-sync',
    lease_expires_at: new Date(startMs + 60_000).toISOString(),
    time_budget_ms: timeBudgetMs,
    resume_first: false,
  });

  const log = { householdId, runId: run?.id };
  let partial = false;
  const reconnectMembers = new Set<string>();
  let observationsIngested = 0;
  const pendingAcks: Array<{ observationId: string; ack: () => Promise<void> }> = [];
  const pendingCursors: Array<{ observationIds: string[]; save: () => Promise<void> }> = [];
  const newObs: HermesObservationRow[] = [];
  const seenBefore: HermesObservationRow[] = [];
  const queuedIds = new Set<string>();
  let gaveUp = 0;
  const toPurge = new Set<string>();
  const createdActions: HermesActionRow[] = [];

  try {
    const [members, memberSettingRows] = await Promise.all([
      getMembers(householdId),
      getMemberSettings(householdId),
    ]);
    const rawSettingsById = new Map(memberSettingRows.map((r) => [r.member_id, r]));
    const memberSettingsById = new Map<string, HermesMemberSettings>();
    for (const m of members) {
      memberSettingsById.set(m.id, toMemberSettings(rawSettingsById.get(m.id), m.role));
    }
    const purgesAfterExtract = (o: HermesObservationRow) =>
      (memberSettingsById.get(o.owner_member_id)?.rawEmailRetention ?? 'purge_after_extract') === 'purge_after_extract';

    for (const plugin of plugins) {
      if (nowFn() >= deadline) {
        partial = true;
        break;
      }
      const sourceScope = `source:${plugin.key}`;
      let priorStrikes = 0;
      try {
        const circuit = await getSourceCircuit(householdId, sourceScope);
        priorStrikes = circuit?.strikes ?? 0;
        if (circuit?.open_until && Date.parse(circuit.open_until) > nowFn()) {
          partial = true;
          continue;
        }
      } catch (error) {
        logSwallowed(ROUTE, 'getCircuit', error, { ...log, source: plugin.key });
        // A circuit lookup failure still lets this source try, inside its budget.
      }

      const pluginBudget = plugin.timeBudgetMs ?? DEFAULT_SOURCE_BUDGET_MS;
      const budgetMs = Math.max(0, Math.min(pluginBudget, deadline - nowFn()));
      const pluginDeadline = nowFn() + budgetMs;
      const cursors = new Map<string, string>();
      if (plugin.usesCursor) {
        try {
          if (plugin.perMember) {
            for (const member of members) {
              const row = await getCursor(householdId, plugin.key, member.id);
              if (row?.cursor) cursors.set(member.id, row.cursor);
            }
          } else {
            const row = await getCursor(householdId, plugin.key, null);
            if (row?.cursor) cursors.set('', row.cursor);
          }
        } catch (error) {
          logSwallowed(ROUTE, 'getCursor', error, { ...log, source: plugin.key });
          // Missing cursors re-read the feed. Ingest dedupes by external id.
        }
      }

      let pollResults;
      try {
        pollResults = await plugin.poll({
          householdId,
          localDay,
          // Unset stays unset: Google then answers in the calendar's own zone, which beats UTC.
          timeZone: householdSettings.timezone?.trim() || undefined,
          members,
          memberSettingsById: new Map(
            members.map((m) => {
              const ms = memberSettingsById.get(m.id)!;
              return [m.id, { email_visibility: ms.emailVisibility, private_mode: ms.privateMode }];
            }),
          ),
          cursors,
          dailyBrainResult: opts.dailyBrain,
          budgetMs,
        });
      } catch (error) {
        logError(ROUTE, error, { ...log, op: 'poll', source: plugin.key });
        partial = true;
        try {
          await upsertSourceCircuit({
            household_id: householdId,
            scope: sourceScope,
            strikes: priorStrikes + 1,
            open_until: new Date(nowFn() + CIRCUIT_OPEN_MS).toISOString(),
            last_status: 'error',
          });
        } catch (error) {
          logSwallowed(ROUTE, 'openCircuit', error, { ...log, source: plugin.key });
          // The pass still continues with the next source.
        }
        continue;
      }

      if (priorStrikes > 0) {
        try {
          await upsertSourceCircuit({
            household_id: householdId,
            scope: sourceScope,
            strikes: 0,
            open_until: null,
            last_status: 'ok',
          });
        } catch (error) {
          logSwallowed(ROUTE, 'resetCircuit', error, { ...log, source: plugin.key });
          // A failed reset leaves the breaker open until it expires.
        }
      }

      for (const res of pollResults) {
        if (res.status === 'needs_reconnect' && res.ownerMemberId) {
          partial = true;
          reconnectMembers.add(res.ownerMemberId);
          await upsertSource({
            household_id: householdId,
            source_key: plugin.key,
            owner_member_id: res.ownerMemberId,
            status: 'needs_reconnect',
            label: plugin.label,
            blurb: plugin.blurb,
            risk_ceiling: plugin.riskCeiling,
          });
          continue;
        }
        const observationIds: string[] = [];
        let cutShort = false;
        for (const obsInput of res.observations) {
          if (nowFn() >= deadline || nowFn() >= pluginDeadline) {
            partial = true;
            cutShort = true;
            break;
          }
          const { observation, created } = await ingestObservation(obsInput, deps.ingestDeps);
          observationIds.push(observation.id);
          const givenUp = !created && startMs - Date.parse(observation.created_at) > RETRY_WINDOW_MS;
          if (givenUp) {
            gaveUp++;
            // Tried for days. Let it leave the queue so newer items are not held up behind it.
            if (!observation.raw_purged_at && purgesAfterExtract(observation)) toPurge.add(observation.id);
          } else if (created) {
            observationsIngested++;
            newObs.push(observation);
          } else if (plugin.ack) {
            // Still queued, so an earlier pass stopped before finishing it. Its raw text may be
            // purged already; the queue still has it.
            seenBefore.push({
              ...observation,
              title: observation.title ?? obsInput.title,
              body: observation.body ?? obsInput.body,
              extract_hint: observation.extract_hint ?? obsInput.extractHint ?? null,
            });
          } else if (
            !observation.raw_purged_at && purgesAfterExtract(observation)
          ) {
            // Extraction purges the raw text, so raw text still here means it never ran.
            seenBefore.push(observation);
          }
          if (plugin.ack) {
            const { ack } = plugin;
            queuedIds.add(observation.id);
            pendingAcks.push({ observationId: observation.id, ack: () => ack.call(plugin, obsInput.externalId, householdId) });
          }
        }
        const { nextCursor } = res;
        if (plugin.usesCursor && nextCursor !== undefined && !cutShort) {
          pendingCursors.push({
            observationIds,
            save: () => upsertCursor(householdId, plugin.key, res.ownerMemberId, nextCursor),
          });
        }
      }
    }

    if (gaveUp > 0) logWarn(ROUTE, 'stopped retrying items after three days', { ...log, count: gaveUp });

    // Not finished in this pass: stay queued, and keep the cursor behind them.
    const unfinished = new Set<string>();
    let toExtract = newObs;
    if (seenBefore.length > 0) {
      try {
        const acted = new Set(await listActedObservationIds(householdId, seenBefore.map((o) => o.id)));
        toExtract = [...newObs, ...seenBefore.filter((o) => !acted.has(o.id))];
      } catch (error) {
        logSwallowed(ROUTE, 'listActed', error, log);
        // Unknown whether they were handled. Retrying could add the same item twice.
        for (const o of seenBefore) unfinished.add(o.id);
      }
    }

    const wanted = await withoutFinishedHaTasks(toExtract, householdId, deps.applyDeps?.dbGetKey ?? dbGet);
    for (const o of toExtract) {
      if (!wanted.includes(o) && purgesAfterExtract(o)) toPurge.add(o.id);
    }
    toExtract = wanted;

    // Items with a ready-made hint need no model, so a slow model must not hold them up.
    const seenTitles: string[] = [];
    for (const part of [toExtract.filter((o) => o.extract_hint), toExtract.filter((o) => !o.extract_hint)]) {
      if (part.length === 0) continue;
      if (nowFn() >= deadline) {
        for (const o of part) unfinished.add(o.id);
        continue;
      }
      const extractRes = await extractHermesActions(
        {
          householdId,
          runId: run.id,
          observations: part,
          members,
          householdSettings,
          memberSettingsById,
          existingOpenLabels: seenTitles,
        },
        // The raw text is erased after the items are saved, so an unfinished item can be retried.
        { ...deps.extractDeps, purgeRaw: async (id) => { toPurge.add(id); } },
      );

      for (const id of extractRes.unprocessedObservationIds) unfinished.add(id);

      // All items of one note are applied together: a later pass skips a note that already has an action.
      const byObservation = new Map<string, ExtractedCandidate[]>();
      for (const candidate of extractRes.candidates) {
        seenTitles.push(candidate.payload.title);
        const group = byObservation.get(candidate.observationId);
        if (group) group.push(candidate);
        else byObservation.set(candidate.observationId, [candidate]);
      }
      for (const [observationId, group] of byObservation) {
        if (nowFn() >= deadline) {
          unfinished.add(observationId);
          continue;
        }
        let failed = false;
        let mayBeSaved = false;
        for (const candidate of group) {
          const owner = members.find((m) => m.id === candidate.ownerMemberId);
          try {
            createdActions.push(await applyHermesAction(
              {
                householdId,
                runId: run.id,
                candidate,
                householdSettings,
                defaultPersonName: owner?.name ?? 'General',
              },
              {
                ...deps.applyDeps,
                upsertItem: (...args) => {
                  mayBeSaved = true;
                  return (deps.applyDeps?.upsertItem ?? dbFamilyDataUpsertItem)(...args);
                },
              },
            ));
            mayBeSaved = true;
          } catch (e) {
            failed = true;
            partial = true;
            logError(ROUTE, e, { ...log, op: 'applyItem', observationId });
          }
        }
        // Retry only when nothing of this note was written. Otherwise a retry could add an item twice.
        if (failed && !mayBeSaved) unfinished.add(observationId);
      }
    }

    const purgeRaw = deps.extractDeps?.purgeRaw ?? dbPurgeHermesObservationRaw;
    for (const id of toPurge) {
      // A queued item keeps its own copy, so only a feed item needs its raw text for the retry.
      if (unfinished.has(id) && !queuedIds.has(id)) continue;
      try {
        await purgeRaw(id);
      } catch (error) {
        logSwallowed(ROUTE, 'purgeRaw', error, { ...log, observationId: id });
        partial = true;
      }
    }

    if (unfinished.size > 0) partial = true;
    for (const { observationId, ack } of pendingAcks) {
      if (unfinished.has(observationId)) continue;
      try {
        await ack();
      } catch (error) {
        logSwallowed(ROUTE, 'ack', error, { ...log, observationId });
        partial = true;
      }
    }
    for (const { observationIds, save } of pendingCursors) {
      if (observationIds.some((id) => unfinished.has(id))) continue;
      try {
        await save();
      } catch (error) {
        logSwallowed(ROUTE, 'saveCursor', error, log);
        partial = true;
      }
    }

    let digestsCreated = 0;
    for (const member of members) {
      const ms = memberSettingsById.get(member.id)!;
      const digest = buildMemberDigest({
        householdId,
        runId: run.id,
        member,
        memberSettings: ms,
        timeZone: tz,
        localDay,
        actions: createdActions,
        reconnectNotice: reconnectMembers.has(member.id),
      });
      if (digest) {
        await upsertDigest(digest);
        digestsCreated++;
      }
    }

    const finalStatus = partial ? 'partial' : 'ok';
    await upsertRun({
      household_id: householdId,
      local_day: localDay,
      status: finalStatus,
      finished_at: new Date(nowFn()).toISOString(),
      lease_owner: null,
      lease_expires_at: null,
      time_budget_ms: timeBudgetMs,
      resume_first: partial,
    });

    return {
      householdId,
      localDay,
      status: finalStatus,
      observationsIngested,
      actionsCreated: createdActions.length,
      digestsCreated,
    };
  } catch (error) {
    logError(ROUTE, error, { ...log, op: 'pass' });
    await upsertRun({
      household_id: householdId,
      local_day: localDay,
      status: 'error',
      finished_at: new Date(nowFn()).toISOString(),
      lease_owner: null,
      lease_expires_at: null,
      time_budget_ms: timeBudgetMs,
      resume_first: true,
    }).catch(swallow(ROUTE, 'recordFailedRun', undefined, log));
    return {
      householdId,
      localDay,
      status: 'error',
      observationsIngested,
      actionsCreated: createdActions.length,
      digestsCreated: 0,
    };
  }
}
