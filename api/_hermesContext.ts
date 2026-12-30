import { dbGet, dbGetHouseholdMembersByHouseholdId, dbGetHouseholdMemory } from './_db.js';
import { PRIVATE_CONTEXT_LISTS, filterVisibleFamilyItems, ownerPrivateKey } from './_hermesPrivacy.js';
import { HERMES_SYSTEM_PROMPT } from './_aiModels.js';
import { OBJECT_TOOLS } from './_hermesObjects.js';
import { HERMES_TOOLS, NON_ADMIN_ALLOWED_TOOLS, type ToolDefinition } from './_hermesTools.js';
import { APP_MAP_DIGEST, MOUNTED_SURFACES } from './_appMap.js';
import { HERMES_SNAPSHOT_KEYS } from './_familyKeys.js';
import { CHILD_QUERY_DOMAINS } from './_hermesQuery.js';
import { isAdultReminder } from '../src/lib/childKeys.js';
import { formatLiveHouseholdData } from '../src/lib/hermesLiveData.js';
import { formatChicagoToday } from '../src/lib/householdDates.js';

export interface HermesContextInput {
  householdId: string;
  viewerMemberId?: string | null;
  callerRole: string;
  canControlDevices: boolean;
  surface: string;
  currentModule?: string;
  clientSnapshot?: string;
  sealedPersona?: string;
  enableTools: boolean;
  /** True only when the server loop will run the object tools for a known caller. */
  objectMemory?: boolean;
  neutralMode: boolean;
  requestedRole?: string;
  modelId: string;
  toolsDegraded?: boolean;
}

export interface HermesContext {
  system: string;
  tools: ToolDefinition[];
  memoryCount: number;
}

export function buildCapabilityManifest(tools: ToolDefinition[]): string {
  if (!tools.length) {
    return '═══ YOUR CAPABILITIES ═══\nYou have no action tools on this surface. You may answer using only the context above and must never claim to have performed an action.';
  }
  return [
    '═══ YOUR CAPABILITIES (role-scoped; this is the complete executable set) ═══',
    ...tools.map((tool) => `- ${tool.name}: ${tool.description}`),
    'You cannot browse the internet, see another household\'s data, or read the private kid journal.',
  ].join('\n');
}

/** Normalize only the generated surface statement for parity assertions. */
export function normalizeSurfaceLine(system: string): string {
  return system.replace(/^You are speaking through: [^\n]+$/m, 'You are speaking through: <surface>.');
}

export function formatHermesSnapshot(data: {
  tasks?: unknown;
  shopping?: unknown;
  appointments?: unknown;
  promises?: unknown;
  meals?: unknown;
  routines?: unknown;
  bills?: unknown;
  pantry?: unknown;
  kidsActivities?: unknown;
  activities?: unknown;
}, now = new Date()): string {
  return formatLiveHouseholdData({
    ...data,
    routines: data.routines ?? [],
    pantry: data.pantry ?? [],
    kidsActivities: data.kidsActivities ?? [],
    activities: data.activities ?? [],
    includeMoney: true,
  }, now.getTime());
}

/** Reads only lists in CHILD_READABLE_KEYS. */
async function loadChildSnapshot(householdId: string, viewerMemberId: string | null): Promise<string> {
  const read = (key: string) => dbGet(key, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId));
  const [tasks, routines, activities, homework] = await Promise.all([
    read(HERMES_SNAPSHOT_KEYS.tasks),
    read(HERMES_SNAPSHOT_KEYS.routines),
    read(HERMES_SNAPSHOT_KEYS.activities),
    read('familyos_homework'),
  ]);
  return formatLiveHouseholdData({
    tasks: Array.isArray(tasks) ? tasks.filter((task) => !isAdultReminder(task)) : tasks,
    routines, activities, homework,
    includeMoney: false,
    childView: true,
  });
}

async function loadServerSnapshot(householdId: string, viewerMemberId: string | null): Promise<string> {
  const keys = HERMES_SNAPSHOT_KEYS;
  const [tasks, adultTasks, shopping, appointments, promises, meals, routines, bills, pantry, kidsActivities, activities] = await Promise.all([
    dbGet(keys.tasks, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.adultTasks, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.shopping, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.appointments, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.promises, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.meals, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.routines, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.bills, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.pantry, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.kidsActivities, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
    dbGet(keys.activities, householdId).then((v) => filterVisibleFamilyItems(v, viewerMemberId)),
  ]);
  return formatLiveHouseholdData({
    tasks: [...(Array.isArray(adultTasks) ? adultTasks : []), ...(Array.isArray(tasks) ? tasks : [])],
    shopping, appointments, promises, meals, routines,
    bills, pantry, kidsActivities, activities,
    includeMoney: true,
  });
}

const PRIVATE_CONTEXT_CAP = 20;

/**
 * The viewer's own private Hermes items, read back from their per-member
 * rows. The key is built from the verified viewer id, so another member's
 * private items are never requested. Loaded independently of the shared
 * snapshot so fresh clients and client-snapshot clients both see them.
 */
async function loadPrivateContextBlock(householdId: string, viewerMemberId: string): Promise<string> {
  const perList = await Promise.all(PRIVATE_CONTEXT_LISTS.map(async ({ key, label }) => {
    const value = await dbGet(ownerPrivateKey(key, viewerMemberId), householdId).catch(() => null);
    if (!Array.isArray(value)) return [] as string[];
    return value
      .filter((row) => row && typeof row === 'object' && !(row as { completed?: unknown }).completed && !(row as { deletedAt?: unknown }).deletedAt)
      .slice(0, PRIVATE_CONTEXT_CAP)
      .map((row) => {
        const item = row as Record<string, unknown>;
        const text = String(item.text || item.title || item.name || item.feeling || item.context || '(no text)');
        const sharedNote = typeof item.sharedWithName === 'string' && item.sharedWithName
          ? ` (also shared with ${item.sharedWithName})`
          : typeof item.sharedByName === 'string' && item.sharedByName && item.sharedBy !== viewerMemberId
            ? ` (shared with you by ${item.sharedByName})`
            : '';
        return `- ${label}: "${text}"${sharedNote}`;
      });
  }));
  const lines = perList.flat();
  if (!lines.length) return '';
  return [
    '═══ THIS PERSON\'S PRIVATE ITEMS (only they can see these) ═══',
    ...lines,
    'Discuss these only with this person. Never copy private content into a shared list, a shared tool call (saveHouseholdBatch, genericAction, updateMemory), or a message anyone else can see. When they ask what is private, use only this list.',
  ].join('\n');
}

const CHILD_QUERY_TOOL: ToolDefinition = {
  name: 'queryHousehold',
  description: 'Read one household list in full when the live-data summary is not enough.',
  input_schema: {
    type: 'object',
    properties: { domain: { type: 'string', enum: CHILD_QUERY_DOMAINS } },
    required: ['domain'],
  },
};

export async function buildHermesContext(input: HermesContextInput): Promise<HermesContext> {
  // The route validates this sealed surface and its memberId before calling us.
  // It intentionally performs no household reads and returns no tools.
  if (input.surface === 'kids-monster') {
    return { system: input.sealedPersona || '', tools: [], memoryCount: 0 };
  }

  const isChild = input.callerRole === 'child' || input.requestedRole === 'child';
  const isAdmin = (input.callerRole === 'admin' || input.callerRole === 'superadmin') && !isChild;
  const tools = input.enableTools
    ? HERMES_TOOLS.filter((tool) => {
      if (OBJECT_TOOLS.has(tool.name) && input.objectMemory !== true) return false;
      if (tool.name === 'controlDevice' || tool.name === 'discoverSmartHome') return (isAdmin || input.canControlDevices) && !isChild;
      return isAdmin || NON_ADMIN_ALLOWED_TOOLS.has(tool.name);
    }).map((tool) => (isAdmin || tool.name !== 'queryHousehold' ? tool : CHILD_QUERY_TOOL))
    : [];

  const [members, memories, serverSnapshot, privateBlock] = await Promise.all([
    dbGetHouseholdMembersByHouseholdId(input.householdId).catch(() => []),
    isAdmin ? dbGetHouseholdMemory(input.householdId).catch(() => []) : Promise.resolve([]),
    // A client snapshot can come from an adult's device in a child mode, so only an adult's is used.
    !isAdmin
      ? loadChildSnapshot(input.householdId, input.viewerMemberId ?? null).catch(() => '')
      : input.clientSnapshot
        ? Promise.resolve('')
        : loadServerSnapshot(input.householdId, input.viewerMemberId ?? null).catch(() => ''),
    // Private items exist only for adults (api/hermes-private.ts).
    isAdmin && input.viewerMemberId
      ? loadPrivateContextBlock(input.householdId, input.viewerMemberId).catch(() => '')
      : Promise.resolve(''),
  ]);
  const memberBlock = members.length
    ? `HOUSEHOLD MEMBERS (name and role): ${members.map((member) => `${member.name} (${member.role})`).join(', ')}`
    : 'HOUSEHOLD MEMBERS: none listed';
  const safeSnapshot = isAdmin ? input.clientSnapshot || serverSnapshot : serverSnapshot;
  const memoryBlock = memories.length
    ? `═══ MY MEMORY (this household only) ═══\n${memories.map((memory) => memory.text).join('\n')}`
    : '═══ MY MEMORY ═══\nNo learned household memories are stored yet.';
  const selfBlock = [
    '═══ ABOUT YOU & THIS APP ═══',
    'You are Hermes inside HotMessExpress (Bear House), a family OS.',
    `Hermes is available through: ${MOUNTED_SURFACES}.`,
    `App directory: ${APP_MAP_DIGEST}.`,
    `You are speaking through: ${input.surface}.`,
    input.currentModule ? `The user is currently looking at: ${input.currentModule}.` : '',
    `Model this turn: ${input.modelId}. Tools: ${input.toolsDegraded ? 'degraded; text only' : tools.length ? 'available' : 'not enabled on this request'}.`,
    `Today in America/Chicago: ${formatChicagoToday()}.`,
    'If asked what model you are running on, answer from "Model this turn" and do not substitute a different model.',
    'If asked what you can do, answer only from the role-scoped capability list below.',
  ].filter(Boolean).join('\n');
  const objectRule = tools.some((tool) => tool.name === 'findObject')
    ? 'For any question about where a household object is, call findObject every time. Never answer from earlier messages or MY MEMORY, because the object may have moved or been forgotten. Save object locations with rememberObject, never updateMemory or genericAction. A location the user wants kept private goes in rememberObject with private true, not in the five private-item tools.'
      + (tools.some((tool) => tool.name === 'lookForObject') ? ' When the user asks you to look or check with a camera, call lookForObject. It never saves. If they then say it is right, call rememberObject with the place from "Possible, not saved".' : '')
      + (tools.some((tool) => tool.name === 'forgetObject') ? '' : ' This user cannot delete or undo a saved object location, see past places, or add a second name. If they ask for that, call no tool, not even genericAction. Say that an adult can do it, and that they can tell you the new place if it moved.')
    : '';
  const truthRules = [
    '═══ TRUTH RULES ═══',
    'Only mention tasks, shopping items, meals, routines, bills, appointments, and activities that appear in the live data. If it is not listed, say you do not see it. Never invent chores or items.',
    !isAdmin
      ? `This account can see only these lists: ${CHILD_QUERY_DOMAINS.join(', ')}. If the user asks about any other household list, say this account cannot see it and that an adult can help. Never guess what is on it.`
      : 'When the user asks to search or check household records for a topic not shown in the live summary (such as car maintenance, registration, home maintenance, history, or private items), call queryHousehold with the matching domain (cars, homeMaintenance, tasks, appointments, activities, homework, private, etc.) before saying it is not listed.',
    'When you call a tool, also write the answer to the user\'s question in your text. Do not answer with a tool call alone.',
    'Do not say a record was saved, added, updated, or completed. The app checks each write and appends a verified summary of what saved and what failed.',
    isAdmin && 'When the user asks to keep something private, call addTask, addShopping, addAppointment, addPromise, or logEmotion once per item with private true, plus shareWith if they name one person who may also see it. Never put private content in saveHouseholdBatch, genericAction, or updateMemory. If those five tools cannot hold it, say so and save nothing. Their existing private items, when listed in context or asked about, may be discussed with them only: use queryHousehold with domain "private" to read them. To rename an existing private task, shopping item, or appointment, call updateTask, updateShopping, or updateAppointment with private true.',
    isAdmin && 'A list of several items goes in one saveHouseholdBatch call so none are dropped, unless the user asked to keep them private. To fill recipes and shop them, call planMeals with ingredients and shop:true.',
    isAdmin && 'When asked to plan dinners or meals without specific dishes named, choose practical family-friendly meals for open days and call planMeals immediately with ingredients and shop:true instead of asking them to list recipes first.',
    'Copy every date the user states into a dueDate or date field as YYYY-MM-DD, using Today in America/Chicago for "tomorrow" and weekdays.',
    isAdmin && 'To change a bill or appointment after it is saved, call updateBill or updateAppointment. Do not add a second copy.',
    'If a task, shopping item, or activity is already listed, the app updates or skips it instead of duplicating it.',
    'When someone asks for help replying calmly to a tense message (from a teacher, landlord, coworker, family member, or ex), offer a calm rewrite and mention they can open the Calm Reply tool.',
    objectRule,
  ].filter(Boolean).join('\n');
  const neutralHint = input.neutralMode && !isChild
    ? '[Hermes Neutral Co-Parent Mode Active]\nUse brief, informative, friendly, firm (BIFF) language focused only on child logistics. Remove blame, sarcasm, and emotion; do not take sides or use wit. Reply with ONLY the ready-to-send message text: no intro such as "Here is...", no label, and no explanation. Do not invent times or details the user did not give and do not use bracketed placeholders for unknown facts.'
    : '';
  const childHint = isChild
    ? '[Child Safety Persona Active]\nKeep answers age-appropriate, kind, and encouraging. Keep replies short: one or two simple ideas in plain sentences, with no sarcasm, no scary detail, and no markdown lists. Do not discuss household finances, billing, or parental legal disagreements. If asked about bills, money, income, or finances, clearly say you cannot access bills or household finances on a child account and suggest asking a parent or adult. If the child mentions feeling in danger, self-harm, or abuse, immediately encourage contacting a trusted adult or crisis support (988).'
    : '';

  return {
    system: [
      HERMES_SYSTEM_PROMPT,
      selfBlock,
      memberBlock,
      safeSnapshot,
      privateBlock,
      memoryBlock,
      truthRules,
      buildCapabilityManifest(tools),
      neutralHint,
      childHint,
    ].filter(Boolean).join('\n\n'),
    tools,
    memoryCount: memories.length,
  };
}
