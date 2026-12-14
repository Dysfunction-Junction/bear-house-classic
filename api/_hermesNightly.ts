import { zonedParts } from '../src/lib/householdDates.js';
import { dbGetHouseholdMembersByHouseholdId } from './_db.js';
import { applyHermesAction, type ApplyDeps } from './_hermesApply.js';
import {
  dbGetHermesCircuit,
  dbGetHermesRun,
  dbGetHermesSettings,
  dbGetHermesSourceCursor,
  dbGetHouseholdMemberSettings,
  dbUpsertHermesCircuit,
  dbUpsertHermesDigest,
  dbUpsertHermesRun,
  dbUpsertHermesSource,
  dbUpsertHermesSourceCursor,
} from './_hermesDb.js';
import { buildMemberDigest } from './_hermesDigest.js';
import { extractHermesActions, type ExtractDeps } from './_hermesExtract.js';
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
import { CIRCUIT_OPEN_MS } from './_router/index.js';

const DEFAULT_SOURCE_BUDGET_MS = 2_000;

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

  let partial = false;
  const reconnectMembers = new Set<string>();
  const ingestedObs: HermesObservationRow[] = [];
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
      } catch {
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
        } catch {
          // Missing cursors re-read the feed. Ingest dedupes by external id.
        }
      }

      let pollResults;
      try {
        pollResults = await plugin.poll({
          householdId,
          localDay,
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
      } catch {
        partial = true;
        try {
          await upsertSourceCircuit({
            household_id: householdId,
            scope: sourceScope,
            strikes: priorStrikes + 1,
            open_until: new Date(nowFn() + CIRCUIT_OPEN_MS).toISOString(),
            last_status: 'error',
          });
        } catch {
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
        } catch {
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
        if (plugin.usesCursor && res.nextCursor !== undefined) {
          try {
            await upsertCursor(householdId, plugin.key, res.ownerMemberId, res.nextCursor);
          } catch {
            partial = true;
          }
        }
        for (const obsInput of res.observations) {
          if (nowFn() >= deadline || nowFn() >= pluginDeadline) {
            partial = true;
            break;
          }
          const ing = await ingestObservation(obsInput, deps.ingestDeps);
          if (ing.created) ingestedObs.push(ing.observation);
          if (plugin.ack) {
            try {
              await plugin.ack(obsInput.externalId, householdId);
            } catch {
              partial = true;
            }
          }
        }
      }
    }

    if (ingestedObs.length > 0 && nowFn() < deadline) {
      const extractRes = await extractHermesActions(
        {
          householdId,
          runId: run.id,
          observations: ingestedObs,
          members,
          householdSettings,
          memberSettingsById,
        },
        deps.extractDeps,
      );

      for (const candidate of extractRes.candidates) {
        if (nowFn() >= deadline) {
          partial = true;
          break;
        }
        const owner = members.find((m) => m.id === candidate.ownerMemberId);
        const action = await applyHermesAction(
          {
            householdId,
            runId: run.id,
            candidate,
            householdSettings,
            defaultPersonName: owner?.name ?? 'General',
          },
          deps.applyDeps,
        );
        createdActions.push(action);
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
      observationsIngested: ingestedObs.length,
      actionsCreated: createdActions.length,
      digestsCreated,
    };
  } catch {
    await upsertRun({
      household_id: householdId,
      local_day: localDay,
      status: 'error',
      finished_at: new Date(nowFn()).toISOString(),
      lease_owner: null,
      lease_expires_at: null,
      time_budget_ms: timeBudgetMs,
      resume_first: true,
    }).catch(() => {});
    return {
      householdId,
      localDay,
      status: 'error',
      observationsIngested: ingestedObs.length,
      actionsCreated: createdActions.length,
      digestsCreated: 0,
    };
  }
}
