import type { HermesExtractHint, HermesMemberSettingsRow } from '../_hermesTypes.js';

export type SourceRiskCeiling = 'micro' | 'standard' | 'careful' | 'deep_risky';
export type ObservationVisibility = 'owner' | 'household' | 'parents';

export interface RawObservationInput {
  householdId: string;
  sourceKey: string;
  ownerMemberId: string;
  externalId: string;
  title: string | null;
  body: string | null;
  link: string | null;
  observedAt?: string;
  visibility?: ObservationVisibility;
  sourceType?: 'email' | 'house_checks' | 'other';
  /** Set only by our own classifiers. Ingest copies it onto the observation row. */
  extractHint?: HermesExtractHint | null;
}

export interface SourcePollResult {
  status: 'ok' | 'needs_reconnect' | 'off';
  ownerMemberId: string | null;
  observations: RawObservationInput[];
  nextCursor?: string;
}

export interface SourcePollMember {
  id: string;
  name: string;
  role: string;
}

export interface DailyBrainSummary {
  shoppingAdded: string[];
  tasksAdded: string[];
  carMaintenanceAdded: string[];
  gmailTasksAdded: string[];
  emotionsFlagged: string[];
}

export interface SourcePollContext {
  householdId: string;
  localDay: string;
  /** Household IANA time zone. */
  timeZone?: string;
  members: SourcePollMember[];
  memberSettingsById: Map<string, Pick<HermesMemberSettingsRow, 'email_visibility' | 'private_mode'>>;
  cursors: Map<string, string>;
  dailyBrainResult?: DailyBrainSummary | { error: string };
  dryRun?: boolean;
  /** Milliseconds this plugin may spend before the pass moves on. */
  budgetMs?: number;
}

export interface SourceDescriptor {
  key: string;
  label: string;
  blurb: string;
  riskCeiling: SourceRiskCeiling;
  perMember: boolean;
}

export interface SourcePlugin extends SourceDescriptor {
  /** Slice of the nightly household budget. Default 2000ms. */
  timeBudgetMs?: number;
  /** When true, the pass loads and saves hermes_source_cursors for this plugin. */
  usesCursor?: boolean;
  poll(ctx: SourcePollContext): Promise<SourcePollResult[]>;
  /** Called after an observation from this plugin is ingested. */
  ack?(externalId: string, householdId: string): Promise<void>;
}
