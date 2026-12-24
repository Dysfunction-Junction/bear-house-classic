/**
 * Hermes object memory: where a household object was last seen.
 * An object is shared with the family, or private to the adult who saved it; the
 * database hides private ones from everyone else. Children use shared ones only. These tools never create a
 * chat run or step, so the object text is stored only in the object tables.
 */
import { lookThroughCameras, type CameraLook } from './_haCameraLook.js';
import { supabaseRestUrl, supabaseServiceHeaders } from './_db.js';
import type { HermesCallerContext } from './_hermesExec.js';
import { hasPrivateRequest } from '../src/lib/hermesPrivacyDetect.js';

export const OBJECT_TOOLS = new Set(['rememberObject', 'findObject', 'forgetObject', 'undoObjectMove', 'nameObject', 'lookForObject']);
const ADULT_TOOLS = new Set(['forgetObject', 'undoObjectMove', 'nameObject', 'lookForObject']);

/** Replaces the user's words as the goal of any run in a turn that uses an object tool. */
export const OBJECT_TURN_GOAL = 'Object memory turn';

export interface ObjectRecord {
  id: string;
  name: string;
  normalizedName: string;
  place: string;
  seenAt: string;
  reportedBy: string | null;
  private?: boolean;
  /** Normalized second names. */
  otherNames?: string[];
  /** The newest report. Undo removes only this one. */
  sightingId?: number;
  reportedByMe?: boolean;
}

export interface ObjectToolResult {
  /** The result names a private object, so a later step of this turn must not write to a shared list. */
  private?: true;
  ok: boolean;
  result: string;
  kind: 'write' | 'read' | 'report';
}

export interface ChatSightings {
  /** Newest first. fresh: the user's message is the direct answer to it. */
  seen: { name: string; place: string; fresh: boolean }[];
  /** The user's message, and the one before it if Hermes asked which object was meant. */
  said: string[];
}

/** What the object tools did earlier in this turn. The model can call them again in a later step. */
export interface ObjectTurnState {
  /** Lets "forget the keys and the passport" finish after the keys are gone. */
  forgottenNames: Set<string>;
  /** Hermes asked which object is meant. Only the user can answer, so another try by the model saves nothing. */
  askedWhich: boolean;
  /** One undo for each message, or a retry would remove an older report too. */
  undone?: boolean;
  /** A place was saved in this turn. An undo now would remove the correction. */
  saved?: boolean;
  /** A look was started in this turn. A second one could pass the time limit of the route. */
  lookStarted?: boolean;
  /** What a camera saw in this turn. Only a later message from the user can confirm it. */
  sawNow?: string;
  /** What cameras saw earlier in this chat. */
  sightings?: ChatSightings;
}

type ObjectCaller = Pick<HermesCallerContext, 'householdId' | 'memberId' | 'memberName' | 'role'>;
export type ObjectRpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

const ADULT_ROLES = new Set(['admin', 'superadmin']);
const MAX_LISTED = 20;

async function callObjectRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(supabaseRestUrl(`rpc/${fn}`), {
    method: 'POST',
    headers: supabaseServiceHeaders(),
    body: JSON.stringify(args),
  });
  // Status only: a Postgres error body can repeat the object name into the logs.
  if (!res.ok) throw new Error(`${fn} failed: ${res.status}`);
  return res.json();
}

const clean = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim();

const singular = (word: string): string => (word.length > 3 ? word.replace(/([^s])s$/, '$1') : word);

/** Lowercase words. Keeps + and # so "C++ book" and "C# book" differ, and marks so non-Latin names survive. */
const split = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().replace(/s['’]s(?![\p{L}\p{N}])/gu, 's').replace(/['’]/g, '').split(/[^\p{L}\p{M}\p{N}+#]+/u).filter(Boolean);

const withoutArticle = (name: string): string => name.replace(/^(?:the|a|an|our)\s+(?=\S)/i, '');

/** The stored key. "The spare keys" and "spare key" are one object. */
export function normalizeObjectName(name: string): string {
  const parts = split(withoutArticle(name.trim()));
  return [...parts.slice(0, -1), ...parts.slice(-1).map(singular)].join(' ');
}

const isMine = (name: string): boolean => /^my\s+\S/i.test(name);

/** "my keys" from Sam becomes "Sam's keys", so two adults' keys stay separate. */
export function resolveObjectName(raw: unknown, memberName: string | undefined): string {
  const name = clean(raw);
  const owner = clean(memberName);
  return isMine(name) && owner ? name.replace(/^my\s+/i, () => `${owner}'s `) : name;
}

const words = (text: string): string[] => split(text).map(singular);
const covers = (a: string[], b: string[]): boolean => b.every((w) => a.includes(w));
const namesOf = (o: ObjectRecord): string[] => [o.normalizedName, ...(o.otherNames ?? [])];

/**
 * matches: the exact name, or every object whose name contains all the words asked for.
 * similar: objects that share only part of the question ("car" for "car keys"). Never an answer.
 */
export function matchObjects(
  raw: unknown,
  memberName: string | undefined,
  objects: ObjectRecord[],
): { matches: ObjectRecord[]; similar: ObjectRecord[] } {
  const plain = clean(raw).replace(/^my\s+(?=\S)/i, '');
  for (const name of [resolveObjectName(raw, memberName), plain]) {
    const exact = objects.filter((o) => namesOf(o).includes(normalizeObjectName(name)));
    if (exact.length) return { matches: exact, similar: [] };
  }
  const asked = words(normalizeObjectName(plain));
  if (!asked.length) return { matches: [], similar: [] };
  const matches = objects.filter((o) => namesOf(o).some((n) => covers(words(n), asked)));
  return { matches, similar: matches.length ? [] : objects.filter((o) => namesOf(o).some((n) => covers(asked, words(n)))) };
}

const GIFT = /\bgifts?\b(?!\s+(?:wrap|bag|box|tag|card|paper))|(?:['’]s|\b(?:his|her|their|the|a|birthday|christmas|xmas|holiday))\s+present\b|\bpresents\b/i;
const NOT = String.raw`\b(?:\w+n['’]t|(?:do|does|did|ca|wo|should|could|must)nt|can\s?not|not|never|no\s?one|nobody)`;
const SECRECY = new RegExp([
  /\bprivate(?:ly)?\b(?!\s+(?:school|lesson|practice|parking|property))/.source,
  /\b(?:secret(?:ly|s)?|surprise|confidential|hush|sh{2,}|hid(?:e|es|ing|den)?|peek(?:ing)?)\b/.source,
  /\bkeep\b[^.?!\n]{0,20}\bquiet\b/.source,
  /\bbetween\s+(?:us|you\s+and\s+me|me\s+and\s+you)\b/.source,
  /\bto\s+(?:yourself|ourselves|myself)\b/.source,
  /\b(?:do\s+not|don['’]?t|never)\s+(?:ever\s+)?(?:let(?!\s+me\b)|tell|show|mention|say)\b/.source,
  /\b(?:do\s+not|don['’]?t|never)\s+want\b[^.?!\n]{0,40}\b(?:know|see|find|finding)\b/.source,
  String.raw`${NOT}\b[^.?!\n]{0,30}\b(?:tell(?!\s+you\b)|finds?\s+out)\b`,
  // "I don't know where it was" is about the speaker. "I never want Sam to know" is not.
  String.raw`(?<!\b(?:i|we|you)\s+(?:(?:do|did|can|could)\s+)?)${NOT}\s+(?:know|see)s?\b`,
  String.raw`${NOT}\s+(?!know|see)\w[^.?!\n]{0,30}\b(?:know|see)s?\b`,
  String.raw`\b(?:(?:must|should)(?:n['’]?t|\s+not)|not\s+supposed\s+to)\b[^.?!\n]{0,15}\bfind\b`,
  String.raw`\b(?:so|where|somewhere)\s+(?:that\s+)?(?!i\b|we\b)[^.?!\n]{0,30}(?:n['’]t|\bnot|\bnever)\b[^.?!\n]{0,15}\bfind\b`,
].join('|'), 'i');

/** Wider than hasPrivateRequest on purpose: a save only you can see is safer than one the whole family can see. */
export const soundsSecret = (userText: string): boolean => SECRECY.test(userText) || hasPrivateRequest([], userText);
const QUESTION = /\?|^\s*(?:any|what|which|where|who|when|how|can|could|should|do|does|did|is|are)\b/i;
const NOT_SHARED = new RegExp(String.raw`(?:${NOT}|\b(?:instead\s+of|rather\s+than))\s+(?:[\w'’]+\s+){0,3}?shared\b`, 'gi');
export const mentionsGift = (text: string): boolean => GIFT.test(text);

/** This save will be private even if the model did not mark it, so nothing else in the reply may write to a shared list. */
export const savesPrivateObject = (actions: { type: string }[], userText: string): boolean =>
  actions.some((a) => a.type === 'rememberObject') && (soundsSecret(userText) || mentionsGift(userText));

/** True when the words of the name appear together in the text. */
function mentions(text: string, name: string): boolean {
  const said = words(text);
  const wanted = words(name);
  return said.some((_, i) => wanted.every((w, k) => said[i + k] === w));
}

/** The model can drop "my". Put it back when the user only ever said "my keys", or "keys" would mean the shared keys. */
function keepMine(name: string, text: string): string {
  if (!name || isMine(name) || !mentions(text, name)) return name;
  const said = words(text);
  const wanted = words(name);
  const always = said.every((_, i) => !wanted.every((w, k) => said[i + k] === w) || said[i - 1] === 'my');
  return always ? `my ${name}` : name;
}

const FORGET_MESSAGE = new RegExp([
  /^\s*((?:(?:ok|okay|yes|yeah|hey|hi|please|now|actually|also|and|then|just|hermes|go\s+ahead\s+and|(?:can|could|would|will)\s+you|you\s+can|i(?:['’]d|\s+would)\s+like\s+you\s+to|i\s+(?:want|need)\s+you\s+to)[\s,.!]+)*)/,
  /(?:forget|delete|remove|erase|get\s+rid\s+of)\s+([\s\S]+?)([\s.!?]*)$/,
].map((pattern) => pattern.source).join(''), 'i');
const POLITE_END = /[\s,.!]+(?:please|now|too|also|thanks|thank\s+you|completely|permanently|entirely|for\s+(?:me|good)|anymore|hermes|from\s+(?:your|the)\s+memory)$/i;

/**
 * The ways to read what a message asks to forget. Empty unless the whole message
 * is one command, so nothing before or after it can cancel or change it.
 */
function forgetPhrases(userText: string): string[] {
  // A command is short. The limit also keeps the pattern fast on a very long message.
  if (userText.length > 500) return [];
  const [, opening = '', rest = '', end = ''] = userText.match(FORGET_MESSAGE) ?? [];
  if (!rest || (end.includes('?') && !/please|(?:can|could|would|will)\s+you/i.test(opening))) return [];
  const phrases = [rest];
  for (let last = rest; POLITE_END.test(last);) phrases.push(last = last.replace(POLITE_END, ''));
  return phrases.flatMap((phrase) => {
    const where = phrase.match(/^where\s+(.+?)\s+(?:are|is|was|were)$/i);
    return where ? [phrase, where[1]] : [phrase];
  });
}

const SCOPE = /\b(private|shared)\s+(?=\S)/i;
const stripScope = (text: string): string => text.replace(SCOPE, '');
const scopeOf = (text: string): string | undefined => text.match(SCOPE)?.[1].toLowerCase();

/** scope is set when "shared" or "private" is not part of a saved name, so it says which of two objects is meant. */
interface ForgetRequest { key: string; scope?: string }

/**
 * What the user's whole message asks to forget, by full name. The model picks the tool
 * input, and it does retry a refused "keys" with "Dana's keys", so a loose match here
 * would delete something nobody named.
 */
function forgetRequests(userText: string, memberName: string | undefined, savedNames: string[]): ForgetRequest[] {
  const key = (phrase: string) => normalizeObjectName(resolveObjectName(phrase, memberName));
  const read = (phrase: string): ForgetRequest | null => {
    if (savedNames.includes(key(phrase))) return { key: key(phrase) };
    const bare = key(stripScope(phrase));
    return savedNames.includes(bare) ? { key: bare, scope: scopeOf(phrase) } : null;
  };
  const phrases = forgetPhrases(userText);
  // The longest reading that is a saved name wins, so "salt and pepper shakers" is not "salt".
  for (const phrase of phrases) {
    const whole = read(phrase);
    if (whole) return [whole];
  }
  for (const phrase of phrases) {
    const parts = phrase.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(read);
    if (parts.every((part) => part !== null)) return parts;
  }
  return [];
}

export function userAskedToForget(
  userText: string,
  normalizedName: string,
  memberName: string | undefined,
  savedNames: string[] = [normalizedName],
): boolean {
  return forgetRequests(userText, memberName, savedNames).some((request) => request.key === normalizedName);
}

/** The objects to delete. More than one means a shared and a private object have this name and the user did not say which. */
function forgetTargets(
  raw: string, userText: string, memberName: string | undefined, objects: ObjectRecord[], forgottenNames: Iterable<string> = [],
): ObjectRecord[] {
  // A second name counts as a saved name here, so it is never split into two others. It does not delete anything itself.
  const saved = [...objects.flatMap(namesOf), ...forgottenNames];
  const key = (name: string) => normalizeObjectName(resolveObjectName(name, memberName));
  const requests = forgetRequests(userText, memberName, saved).filter((request) =>
    request.key === key(raw)
    || (request.scope !== undefined && request.scope === scopeOf(raw) && request.key === key(stripScope(raw))));
  return objects.filter((o) => requests.some((request) =>
    request.key === o.normalizedName && (!request.scope || (request.scope === 'private') === (o.private === true))));
}

/** The text as words, with "my" as the owner's name, because that is how "my watch" is saved. */
const spokenWords = (text: string, memberName: string | undefined): string[] =>
  words(text.replace(/\bprivate\s+/gi, '').replace(/\bmy\b/gi, () => `${clean(memberName)}'s`));

/** The objects that the text calls by a full name. "The shared keys" is not the private "keys". */
function namedInFull(text: string, objects: ObjectRecord[], memberName: string | undefined): ObjectRecord[] {
  const said = spokenWords(text, memberName);
  return objects.filter((o) => namesOf(o).some((n) => {
    const wanted = words(n);
    return said.some((_, i) => said[i - 1] !== 'shared' && wanted.every((w, k) => said[i + k] === w));
  }));
}

/** Two names that could mean one thing: "watch" and "Sam's watch", or "Dana's necklace" and "birthday necklace". */
function couldBeSame(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  // The thing itself comes last, or before "for": "necklace for Dana".
  const things = (name: string[]) => [name[name.length - 1], name[name.indexOf('for') - 1]].filter(Boolean);
  return covers(x, y) || covers(y, x) || things(x).some((thing) => things(y).includes(thing));
}

const UNDO = /\b(?:undo|revert|take\s+(?:that|it)\s+back|scratch\s+that|by\s+mistake|(?:was|is|that['’]s)\s+(?:a\s+)?(?:wrong|mistake|incorrect))\b/i;
const NOT_UNDO = new RegExp(String.raw`${NOT}\s+(?:\w+\s+){0,2}?(?:undo|revert)\b`, 'i');
const RECENT_MS = 60 * 60_000;
/** "Add batteries for the drill to the list" names an object, but does not say where it is. */
const REQUEST = /\b(?:add|buy|order|remind|schedule|list)\b/i;
const FILLER = new Set(['the', 'a', 'an', 'my', 'our', 'your', 'in', 'on', 'at', 'of', 'to', 'by', 'and']);

/** Every meaningful word of the place is in the message. The model saves "the garage" as well as "garage". */
function saysPlace(said: string[], place: string, memberName: string | undefined): boolean {
  const wanted = spokenWords(place, memberName).filter((w) => !FILLER.has(w));
  return wanted.length > 0 && covers(said, wanted);
}

const NOT_SAVED = 'Possible, not saved: ';
const ASKS_WHICH = 'Not saved yet, because you keep something similar private';

/** The camera sightings in the chat. They are read from the replies, because the server keeps no chat. */
export function chatSightings(messages: { role: string; content: string }[]): ChatSightings {
  let first = messages.length - 1;
  const said = messages.slice(first).map((m) => m.content);
  if (messages[first - 1]?.content.includes(ASKS_WHICH) && messages[first - 2]?.role === 'user') {
    first -= 2;
    said.unshift(messages[first].content);
  }
  const seen = messages.flatMap(({ role, content }, i) => {
    const at = role === 'assistant' ? content.lastIndexOf(NOT_SAVED) : -1;
    if (at < 0) return [];
    const line = content.slice(at + NOT_SAVED.length).split('\n')[0].replace(/\.\s*$/, '');
    // A place has no colon, but a name can have one.
    const cut = line.lastIndexOf(': ');
    return cut < 0 ? [] : [{ name: line.slice(0, cut), place: line.slice(cut + 2), fresh: i === first - 1 }];
  }).reverse();
  return { seen, said };
}

const YES_WORDS = /(?:yes|yeah|yep|yup|correct|(?:that|it)['’]?s\s+(?:it|right|correct)|save\s+(?:it|that|them))/.source;
/** The whole message is a confirmation. "Yeah, I doubt it" is not one. */
const YES = new RegExp(String.raw`^\s*(?:(?:ok|okay|sure|please)[\s,]+)*${YES_WORDS}(?:[\s,.!]+(?:${YES_WORDS}|please|thanks|thank\s+you|hermes|no\s+rush))*[\s.!]*$`, 'i');
const TAKES_BACK = new RegExp(String.raw`${NOT}|\b(?:no|nope|wrong|never\s?mind|cancel|stop|wait|forget)\b`, 'i');
const IS = new Set(['is', 'are']);
const IT_IS = new Set(['theyre', 'its']);
const THEM = new Set(['it', 'they', 'them', 'those', 'these']);
const PUT = new Set(['left', 'put', 'found', 'moved', 'placed', 'dropped', 'kept']);
const ADVERBS = new Set(['still', 'now', 'actually', 'both', 'all', 'just', 'back', 'right', 'over']);
const POSITIONS = new Set(['in', 'on', 'at', 'under', 'behind', 'by', 'near', 'next', 'beside', 'inside', 'above', 'below', 'between', 'outside']);
const NOT_A_FACT = new RegExp(String.raw`${NOT}|\b(?:no|if|when|whether|unless|maybe|gone|missing|doubt|hope|hopefully|check|make\s+sure|should|always|usually|instead|(?:did|do|does|are|is|was)\s+(?:you|it|they)|you\s+(?!remember|save|note))\b`, 'i');

/**
 * One part of the message says where the object is: "they're on the counter", "my keys are in the drawer" or
 * "I left them on the shelf". Any other mention of a place ("I'll check the counter") does not count.
 */
function statesPlace(text: string, names: string[], place: string, memberName: string | undefined): boolean {
  const things = new Set(names.map((n) => words(n).pop()));
  return text.split(/[,.;!\n]+|(?<=\?)|\bbut\b/i).some((part) => {
    if (NOT_A_FACT.test(part) || (part.includes('?') && !/\b(?:remember|save|note)\b/i.test(part))) return false;
    const said = spokenWords(part, memberName);
    return said.some((word, i) => {
      let at = -1;
      if (IT_IS.has(word)) at = i + 1;
      else if ((THEM.has(word) || things.has(word)) && IS.has(said[i + 1])) at = i + 2;
      else if (i > 0 && PUT.has(word)) {
        const thing = said.slice(i + 1, i + 5).findIndex((w) => THEM.has(w) || things.has(w));
        if (thing >= 0) at = i + thing + 2;
      }
      while (at >= 0 && ADVERBS.has(said[at])) at += 1;
      return at >= 0 && POSITIONS.has(said[at]) && saysPlace(said.slice(at), place, memberName);
    });
  });
}

/**
 * A camera sighting counts only when a person confirms it: "yes" as the direct answer, or a message that states
 * the place. The model could also save it after "thanks". Returns the place to save, or null.
 */
function confirmedPlace(chat: ChatSightings, names: string[], place: string, memberName: string | undefined): string | null {
  const about = chat.seen.filter((s) => names.some((n) => couldBeSame(n, s.name)));
  const meaning = (text: string) => spokenWords(text, memberName).filter((w) => !FILLER.has(w) && !POSITIONS.has(w));
  const fresh = about.find((s) => s.fresh);
  // The message before this one counts only if this one answers "which one?".
  const answersWhich = (text: string) => !TAKES_BACK.test(text)
    && (/\b(?:shared|private|mine)\b/i.test(text) || names.some((n) => covers(words(text), words(n).slice(-1))));
  const said = chat.said.slice(-1).every(answersWhich) ? chat.said : chat.said.slice(-1);
  if (said.some((text) => statesPlace(text, names, place, memberName))) return place;
  // The words of the sighting, not of the model.
  if (fresh && said.length === chat.said.length && YES.test(said[0])) return fresh.place;
  // A place that has nothing in common with a sighting did not come from it.
  return about.some((s) => meaning(s.place).some((w) => meaning(place).includes(w))) ? null : place;
}

const POLITE = new Set(['|', 'yes', 'ok', 'okay', 'sure', 'hey', 'hi', 'hermes', 'please', 'now', 'can', 'could', 'would', 'will', 'you', 'thanks', 'again', 'too', 'quickly'].map(singular));
const LOOK = new Set(['look', 'check', 'search', 'see', 'scan', 'find', 'use', 'try', 'peek', 'spot']);
const INTO = new Set(['in', 'at', 'through', 'with', 'using', 'via']);
const ARTICLES = new Set(['the', 'my', 'our']);
const GENERIC = new Set(['camera', 'cam', 'the', 'stream', 'live', 'view', 'snapshot', 'wyze', 'hd', 'sd']);
const NOT_IN_OBJECT = new Set([...PUT, ...IS, 'i', 'we', 'you', 'who', 'out', 'if', 'has', 'had']);
/** "I can't find my keys, ..." and "Where are my keys? ..." can come before the command. */
const PREFACE = /^\s*(?:(?:i|we)\s+(?:still\s+)?(?:do\s+not|don['’]?t|can['’]?t|cannot|can\s+not)\s+(?:know|find|see|remember)|where(?:['’]?s|\s+is|\s+are))\b[^,.;:!?\n]*[,.;:!?\n]+/i;

/**
 * The cameras that the user's message tells Hermes to look through. A camera can be in a bedroom, so the whole
 * message must be one command, "look for my keys in the kitchen", or one answer, "the kitchen and the den".
 * For anything else this returns none, and Hermes asks.
 */
export function namedCameras(userText: string, object: string, cameras: string[]): string[] {
  const t = userText.replace(PREFACE, '').split(/[,.;:!?\n]+/).flatMap((part, i) => [...(i ? ['|'] : []), ...words(part)]);
  const names = cameras.flatMap((camera) => {
    const full = words(camera);
    const from = full.findIndex((w) => !GENERIC.has(w));
    const to = full.length - [...full].reverse().findIndex((w) => !GENERIC.has(w));
    return [{ camera, name: full }, ...(from < 0 ? [] : [{ camera, name: full.slice(from, to) }])];
  }).filter(({ name }) => name.length > 0);
  const thing = words(object).pop();
  while (POLITE.has(t[t.length - 1])) t.pop();
  let p = 0;
  const skip = (set: Set<string>) => { while (p < t.length && set.has(t[p])) p += 1; };
  /** Reads "my car keys" or "them". It must end with the object, so "my keys Mana lost" is not one. */
  const readObject = (): boolean => {
    let end = p;
    while (end < t.length && t[end] !== '|' && !INTO.has(t[end])) end += 1;
    const size = end - p;
    const last = t[end - 1];
    if (!size || size > 5 || t.slice(p, end).some((w) => NOT_IN_OBJECT.has(w)) || !(last === thing || (size === 1 && THEM.has(last)))) return false;
    p = end;
    return true;
  };
  const found = new Set<string>();
  /** Reads the camera with the longest name that starts here. */
  const readCamera = (needsWord: boolean): boolean => {
    const start = p;
    const here = () => names.filter(({ name }) => name.every((w, k) => t[p + k] === w));
    // "My Bedroom" can be the name of a camera.
    if (!here().length) skip(ARTICLES);
    const matches = here();
    const size = Math.max(0, ...matches.map(({ name }) => name.length));
    const next = t[p + size];
    const hasWord = next === 'camera' || next === 'cam' || GENERIC.has(t[p + size - 1]);
    // "Look with Mana" is not the camera "Mana Cam".
    if (!size || (needsWord && !hasWord)) {
      p = start;
      return false;
    }
    matches.filter(({ name }) => name.length === size).forEach(({ camera }) => found.add(camera));
    p += size + (next === 'camera' || next === 'cam' || next === 'one' ? 1 : 0);
    return true;
  };

  skip(POLITE);
  if (LOOK.has(t[p])) {
    const verb = t[p];
    p += 1;
    const start = p;
    if (t[p] === 'for') p += 1;
    if ((p > start || verb === 'find' || verb === 'see' || verb === 'spot') && readObject()) {
      const comma = t[p] === '|';
      if (comma) p += 1;
      if (!(INTO.has(t[p]) || (comma && LOOK.has(t[p])))) return [];
      if (LOOK.has(t[p])) p += 1;
    } else p = start;
  }
  const withWord = t[p] === 'with' || t[p] === 'using';
  if (INTO.has(t[p])) p += 1;
  if (!readCamera(withWord)) return [];
  for (let more = true; more;) {
    const start = p;
    if (t[p] === '|') p += 1;
    if (t[p] === 'and' || t[p] === 'or') p += 1;
    if (t[p] === 'in') p += 1;
    more = p > start && readCamera(false);
    if (!more) p = start;
  }
  if (t[p] === 'for') {
    p += 1;
    if (!readObject()) return [];
  }
  return p === t.length ? cameras.filter((camera) => found.has(camera)) : [];
}

/** "Did you undo that?" and "Don't undo it" are not requests to undo. */
export const askedToUndo = (text: string): boolean =>
  UNDO.test(text) && !NOT_UNDO.test(text) && !(/\?\s*$/.test(text) && !/\b(?:can|could|would|will)\s+you\b|\bplease\b/i.test(text));

export function formatAge(seenAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(seenAt)) / 60_000);
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (!Number.isFinite(minutes)) return 'at an unknown time';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return ago(minutes, 'minute');
  if (minutes < 48 * 60) return ago(Math.floor(minutes / 60), 'hour');
  return ago(Math.floor(minutes / (24 * 60)), 'day');
}

const alsoCalled = (o: ObjectRecord): string => (o.otherNames?.length ? ` (also called ${o.otherNames.join(', ')})` : '');

const describe = (o: ObjectRecord, now: number): string =>
  `${o.name}${alsoCalled(o)}: ${o.place} (${o.reportedBy ?? 'a former member'} said so ${formatAge(o.seenAt, now)}${o.private ? '; only you can see this' : ''})`;

const flag = (objects: { private?: boolean }[]): { private?: true } => (objects.some((o) => o.private) ? { private: true } : {});

const nameList = (objects: ObjectRecord[]): string => {
  const names = [...new Set(objects.map((o) => o.name))];
  const more = names.length - MAX_LISTED;
  return names.slice(0, MAX_LISTED).join(', ') + (more > 0 ? `, and ${more} more` : '');
};

/** What the user reads after a look. Every case is a complete answer, so the model has no reason to try again. */
function describeLook(name: string, seen: CameraLook): string {
  switch (seen.status) {
    case 'looked': {
      const { sighting } = seen;
      return sighting
        ? `${NOT_SAVED}${name}: ${sighting.place} (${sighting.camera}).\nIf that is right, say "yes, save it".`
        : `I did not see ${name} (${seen.cameras.join(', ')}). It can be out of view.`;
    }
    case 'choose':
      return seen.cameras.length
        ? `Which camera do you want? You can name up to 3: ${seen.cameras.slice(0, MAX_LISTED).join(', ')}.`
        : 'No camera sends a picture right now.';
    case 'camera_off': return `No picture right now from: ${seen.cameras.join(', ')}.`;
    case 'offline': return 'The cameras are offline, because Home Assistant does not answer. I can look when it is back.';
    case 'bad_token': return 'Home Assistant is on, but it refused the saved access token. Add a new token in Settings, under Your Home Assistant.';
    case 'not_connected': return 'No Home Assistant is connected for this household, so I have no cameras to look through.';
    case 'no_cameras': return 'Home Assistant is on, but it has no cameras.';
    case 'no_reader': return 'I cannot read pictures, because no Google AI key is set.';
    case 'busy': return 'I looked several times just now. Try again in a minute.';
    case 'failed': return 'I got a picture, but I could not check it this time.';
  }
}

export async function executeObjectTool(
  caller: ObjectCaller,
  tool: string,
  params: Record<string, unknown>,
  deps: { rpc?: ObjectRpc; now?: () => number; userText?: string; earlierUserText?: string; turn?: ObjectTurnState; look?: typeof lookThroughCameras } = {},
): Promise<ObjectToolResult> {
  const rpc = deps.rpc ?? callObjectRpc;
  const now = (deps.now ?? Date.now)();
  const scope = { p_household_id: caller.householdId, p_member_id: caller.memberId };
  const userText = deps.userText ?? '';
  const named = withoutArticle(clean(params.name));
  const earlier = deps.earlierUserText ?? '';
  // "In the car" answers "Where did I put my keys?", so that message says whose keys they are.
  const asked = keepMine(named, mentions(userText, named) ? userText : earlier);

  // The database checks the stored role again.
  const isChild = caller.role === 'child';
  if (!isChild && !ADULT_ROLES.has(caller.role)) {
    return { ok: false, kind: 'report', result: 'You cannot use object locations.' };
  }
  if (isChild && ADULT_TOOLS.has(tool)) {
    return { ok: false, kind: 'report', result: tool === 'lookForObject'
      ? 'Only adults can look through the cameras.'
      : 'Nothing was changed. Only adults can delete, undo or rename an object. If it moved, tell me where it is now.' };
  }

  // Without a name, "my keys" would act on the shared "keys".
  if (tool !== 'findObject' && isMine(asked) && !clean(caller.memberName)) {
    return { ok: false, kind: 'report', result: 'Nothing was changed. I could not check your name just now, so I cannot tell which one is yours.' };
  }

  if (tool === 'rememberObject') {
    const name = resolveObjectName(asked, caller.memberName);
    let place = clean(params.place);
    const normalized = normalizeObjectName(name);
    if (!normalized || !place) {
      return { ok: false, kind: 'write', result: 'Tell me both the object and where it is.' };
    }
    const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];
    // A camera can have seen it under its other name.
    const names = [name, ...objects.filter((o) => namesOf(o).some((n) => couldBeSame(n, name))).flatMap(namesOf)];
    const { sawNow, sightings } = deps.turn ?? {};
    const sameAs = (n: string, m: string) => covers(words(n), words(m)) || covers(words(m), words(n));
    // "Look for my keys. The car keys are in the garage" is about two objects.
    if (sawNow && names.some((n) => couldBeSame(n, sawNow))
      && (names.some((n) => sameAs(n, sawNow)) || !statesPlace(userText, [name], place, caller.memberName))) {
      return { ok: false, kind: 'report', result: `Not saved: ${name}. First tell me if the camera is right.` };
    }
    const confirmed = sightings ? confirmedPlace(sightings, names, place, caller.memberName) : place;
    if (!confirmed) return { ok: false, kind: 'report', result: `Not saved: ${name}. To save it, tell me "${name} is in" and the place.` };
    place = confirmed;
    const mine = objects.filter((o) => o.private);
    const like = (o: ObjectRecord, k: string) => namesOf(o).some((n) => couldBeSame(n, k));
    const isSaved = objects.some((o) => namesOf(o).includes(normalized));
    const bare = stripScope(name);
    const bareKey = normalizeObjectName(bare);
    // "Shared" and "private" say which object is meant only if that is unclear without them. "Shared drive" can be a name.
    // The question below tells the user to say "the shared clicker", so that must find the clicker.
    const mayBeMine = (o: ObjectRecord) => mine.some((m) => namesOf(m).some((n) => namesOf(o).includes(n)));
    const dropScope = !isSaved && (scopeOf(name) === 'private' || mine.some((o) => like(o, bareKey))
      || objects.some((o) => !o.private && namesOf(o).includes(bareKey) && mayBeMine(o)));
    const saveAs = dropScope ? { name: bare, key: bareKey } : { name, key: normalized };
    const plain = stripScope(named).replace(/^my\s+/i, '');
    const key = saveAs.key;
    const longer = (a: string, b: string) => a !== b && covers(words(a), words(b));

    // Which private objects did the user call by their full name? "The shared keys" is not the private "keys".
    const spoken = mentions(userText, plain) ? userText : `${earlier}\n${userText}`;
    const namedMine = namedInFull(spoken, mine, caller.memberName);
    const saysMine = namedMine.some((o) => namesOf(o).includes(key));
    const saysShared = !saysMine && !/\bmine\b/i.test(userText)
      && [plain, bare].some((n) => mentions(userText.replace(NOT_SHARED, ' '), `shared ${n}`));

    // An earlier message counts if it is about this object, or if this one does not name it. A request for
    // secrecy just before always counts: if that was about something else, the reply still says "Only you can see this".
    const about = !mentions(userText, named) || mentions(earlier, named);
    const justBefore = earlier.split('\n').pop() ?? '';
    const before = about ? earlier : justBefore;
    // "I got Dana's present", then "It's a necklace". A question ("Any gift ideas for Grandma?") does not announce a gift.
    const giftBefore = mentionsGift(about ? earlier : QUESTION.test(justBefore) ? '' : justBefore);
    const isPrivate = soundsSecret(userText) || mentionsGift(`${userText}\n${name}`)
      || (!saysShared && (Boolean(params.private) || soundsSecret(before) || giftBefore));
    if (isChild && isPrivate) {
      return { ok: false, kind: 'report', result: 'Not saved. Your whole family can see where things are, and this sounds private.' };
    }

    // The model can shorten "Dana's necklace" to "necklace", which may be the name of a shared one.
    const shortened = namedMine.filter((o) => like(o, key) && !(namesOf(o).some((n) => longer(key, n)) && mentions(userText, plain)));
    // Any other saved name is enough only if the user said it and it is not short for a private one.
    const called = (some: ObjectRecord[]) => some.find((o) => o.normalizedName === key) ?? some.find((o) => namesOf(o).includes(key));
    const own = called(mine);
    const open = called(objects.filter((o) => !o.private));
    const settled = saysShared || own !== undefined
      || (open !== undefined && mentions(spoken, plain) && !mine.some((o) => namesOf(o).some((n) => longer(n, key))));
    // Your private "garage remote" and a shared "clicker" that is also called "garage remote" may be one thing.
    const linked = own || !open ? [] : mine.filter((o) => namesOf(o).some((n) => namesOf(open).includes(n)));
    const unclear = isPrivate || saysMine ? []
      : shortened.length ? shortened
        : linked.length && !saysShared ? linked
        : settled ? [] : mine.filter((o) => like(o, key));
    if (deps.turn?.askedWhich) {
      return { ok: false, kind: 'report', result: `Not saved: ${saveAs.name}. Please answer the question first, then tell me again.` };
    }
    if (unclear.length) {
      if (deps.turn) deps.turn.askedWhich = true;
      return {
        ok: false,
        kind: 'report',
        private: true,
        result: `${ASKS_WHICH}: ${nameList(unclear)}. If you mean that one, tell me again with its full name. If the family can see this one, call it "the shared ${saveAs.name}".`,
      };
    }
    // A second name is saved under the object's own name. Your private object comes before a shared one, unless you said "shared".
    // A private save never uses the name of a shared object: a later report by the name you used must find it.
    // If you already keep that thing private under its other name, the save moves it, so that there is no second, old note.
    const target = saysShared && !isPrivate ? open : own ?? (isPrivate ? (linked.length === 1 ? linked[0] : undefined) : open);
    const bySecondName = !isPrivate && target === open && open !== undefined && open.normalizedName !== key;
    const saved = (await rpc('hermes_object_remember', {
      ...scope, p_name: target?.name ?? saveAs.name, p_normalized_name: target?.normalizedName ?? key, p_place: place,
      // null: the database keeps it private if you already have a private object with this name.
      p_private: isPrivate ? true : saysShared || bySecondName ? false : null,
    })) as { name: string; previousPlace: string | null; private: boolean; sharedCopy: boolean };
    if (deps.turn) deps.turn.saved = true;
    const sharedPlace = objects.find((o) => !o.private && o.normalizedName === (target?.normalizedName ?? key))?.place;
    const moved = saved.previousPlace && saved.previousPlace.toLowerCase() !== place.toLowerCase();
    const notes = [
      saved.private ? ' Only you can see this.' : '',
      // With its place: the model took the old private place for the one that the family sees.
      saved.sharedCopy ? ` The rest of the family still sees a shared ${saved.name}${sharedPlace ? `: ${sharedPlace}` : ''}. To delete that one, say "forget the shared ${saved.name}".` : '',
      // No advice to delete: the shared object can be a different thing.
      isPrivate && !own && open && !saved.sharedCopy ? ` This is also a name for the shared ${open.name}, which the family can still see.` : '',
    ].join('');
    return { ok: true, kind: 'write', result: `${saved.name}: ${place}${moved ? ` (was: ${saved.previousPlace}${saved.private && saved.sharedCopy ? ', also private' : ''})` : ''}${notes && '.'}${notes}`, ...flag([saved]) };
  }

  const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];

  if (tool === 'findObject') {
    if (!asked) {
      if (!objects.length) return { ok: true, kind: 'read', result: 'No object locations are saved yet.' };
      const more = objects.length - MAX_LISTED;
      const lines = objects.slice(0, MAX_LISTED).map((o) => describe(o, now));
      return { ok: true, kind: 'read', result: lines.join('\n') + (more > 0 ? `\nAnd ${more} more.` : ''), ...flag(objects) };
    }
    let { matches: found, similar } = matchObjects(asked, caller.memberName, objects);
    if (!found.length && scopeOf(asked)) {
      // "My private watch" is saved as "Sam's watch".
      const inScope = objects.filter((o) => (o.private === true) === (scopeOf(asked) === 'private'));
      for (const some of [inScope, objects]) {
        if (!found.length) ({ matches: found, similar } = matchObjects(stripScope(asked), caller.memberName, some));
      }
    }
    // Not found and ambiguous are successful lookups. A failure here would trip the loop's failure limit.
    if (!found.length) return { ok: true, kind: 'read', result: `No saved location for ${asked}.${similar.length ? ` Similar names: ${nameList(similar)}.` : ''}`, ...flag(similar) };
    // Every object with exactly this name is an answer, for example a shared and a private one.
    const exactKeys = [asked, stripScope(asked)].flatMap((n) => [resolveObjectName(n, caller.memberName), n.replace(/^my\s+(?=\S)/i, '')]).map(normalizeObjectName);
    if (new Set(found.map((o) => o.normalizedName)).size === 1 || found.every((o) => namesOf(o).some((n) => exactKeys.includes(n)))) {
      // Your private "clicker" is the shared "garage remote" that is also called "clicker", so both names show it.
      const shown = scopeOf(asked) === 'shared' ? found : [...found, ...objects.filter((o) => o.private && !found.includes(o)
        && found.some((f) => !f.private && namesOf(f).some((n) => namesOf(o).includes(n))))];
      if (params.history === true && !isChild) {
        const parts = await Promise.all(shown.map(async (o) => {
          const past = (await rpc('hermes_object_history', { ...scope, p_object_id: o.id })) as Pick<ObjectRecord, 'place' | 'seenAt' | 'reportedBy'>[];
          const lines = past.map((s) => `- ${s.place} (${s.reportedBy ?? 'a former member'} said so ${formatAge(s.seenAt, now)})`);
          return [`${o.name}${o.private ? ' (only you can see this)' : ''}, newest first:`, ...lines].join('\n');
        }));
        return { ok: true, kind: 'read', result: parts.join('\n'), ...flag(shown) };
      }
      return { ok: true, kind: 'read', result: shown.map((o) => describe(o, now)).join('\n'), ...flag(shown) };
    }
    return { ok: true, kind: 'read', result: `More than one match. Which one: ${nameList(found)}?`, ...flag(found) };
  }

  if (tool === 'lookForObject') {
    const answer = (result: string, about: ObjectRecord[] = []): ObjectToolResult => ({
      ok: true, kind: 'read', result, ...(soundsSecret(userText) || mentionsGift(`${userText}\n${asked}`) ? { private: true as const } : flag(about)),
    });
    if (!asked) return answer('Tell me what to look for.');
    const name = resolveObjectName(asked, caller.memberName);
    if (deps.turn?.lookStarted) return answer(`I look one time for each message. To look for ${name}, ask me in a new message.`);
    if (deps.turn) deps.turn.lookStarted = true;
    const { matches } = matchObjects(asked, caller.memberName, objects);
    const last = matches.length === 1 ? `\nLast saved place: ${describe(matches[0], now)}` : '';
    const seen = await (deps.look ?? lookThroughCameras)({
      householdId: caller.householdId, object: stripScope(named).replace(/^my\s+/i, ''), pick: (cameras) => namedCameras(userText, named, cameras),
    });
    if (seen.status === 'looked' && seen.sighting && deps.turn) deps.turn.sawNow = name;
    return answer(describeLook(name, seen) + (seen.status === 'choose' || (seen.status === 'looked' && seen.sighting) ? '' : last), matches);
  }

  if (tool === 'forgetObject') {
    const [target, ...others] = forgetTargets(asked, userText, caller.memberName, objects, deps.turn?.forgottenNames);
    if (others.length) {
      return {
        ok: false,
        kind: 'report',
        result: `Nothing was forgotten. There is a shared ${target.name} and a private one. Send only "forget the shared ${target.name}" or "forget the private ${target.name}".`,
        private: true,
      };
    }
    if (!target) {
      const { matches, similar } = matchObjects(stripScope(asked), caller.memberName, objects);
      const near = matches.length ? matches : similar;
      return {
        ok: false,
        kind: 'report',
        result: near.length
          ? `Nothing was forgotten. To delete one, send only "forget" and its full name: ${nameList(near)}.`
          : `Nothing was forgotten. No saved location for ${asked || 'that'}.`,
        ...flag(near),
      };
    }
    const alias = objects.find((o) => o !== target && o.otherNames?.includes(target.normalizedName));
    if (alias && !scopeOf(userText)) {
      return {
        ok: false,
        kind: 'report',
        result: `Nothing was forgotten. ${alias.name} is also called ${target.name}. To delete the other one, send only "forget the ${target.private ? 'private' : 'shared'} ${target.name}".`,
        ...flag([alias, target]),
      };
    }
    const deleted = await rpc('hermes_object_forget', { ...scope, p_object_id: target.id });
    deps.turn?.forgottenNames.add(target.normalizedName);
    if (deleted !== true) return { ok: false, kind: 'report', result: `${target.name} was already forgotten.` };
    return {
      ok: true,
      kind: 'report',
      result: `Forgot ${target.private ? 'the private ' : ''}${target.name} and everywhere it was seen. Earlier chat messages may still mention it.`,
      ...flag([target]),
    };
  }

  /** The objects with this name. "Shared" or "private" picks one if two have it. */
  const pick = (name: string): ObjectRecord[] => {
    const { matches } = matchObjects(name, caller.memberName, objects);
    if (matches.length) return matches;
    const wanted = scopeOf(name);
    return wanted ? matchObjects(stripScope(name), caller.memberName, objects).matches.filter((o) => (o.private === true) === (wanted === 'private')) : [];
  };
  const which = (found: ObjectRecord[]): string =>
    new Set(found.map((o) => o.normalizedName)).size === 1
      ? `There is a shared ${found[0].name} and a private one. Say which one you mean.`
      : `Which one: ${nameList(found)}?`;

  if (tool === 'undoObjectMove') {
    const nothing = (result: string, about: ObjectRecord[] = []): ObjectToolResult =>
      ({ ok: false, kind: 'report', result: `Nothing was undone. ${result}`, ...flag(about) });
    if (deps.turn?.undone) return nothing('I undo one report for each message.');
    if (deps.turn?.saved) return nothing('I just saved the place you gave me.');
    if (!askedToUndo(userText)) return nothing('If the last report was wrong, say "undo that" or tell me the right place.');
    const spokenName = stripScope(named).replace(/^my\s+/i, '');
    let found = asked ? pick(asked) : [];
    const scopeSaid = scopeOf(userText);
    if (found.length > 1 && scopeSaid) found = found.filter((o) => (o.private === true) === (scopeSaid === 'private'));
    if (!spokenName || !mentions(userText, spokenName)) {
      // "Undo that" is the report in the message just before: yours, recent, and with this object and place in it.
      const justBefore = earlier.split('\n').pop() ?? '';
      const isReport = !QUESTION.test(justBefore) && !REQUEST.test(justBefore) && !askedToUndo(justBefore) && !forgetPhrases(justBefore).length;
      const said = spokenWords(justBefore, caller.memberName);
      const reported = !isReport ? [] : namedInFull(justBefore, objects, caller.memberName).filter((o) =>
        o.reportedByMe && now - Date.parse(o.seenAt) <= RECENT_MS && saysPlace(said, o.place, caller.memberName));
      if (reported.length !== 1 || (found.length > 0 && !found.includes(reported[0]))) return nothing('Tell me the name of the object.');
      found = reported;
    }
    if (!found.length) return nothing(`No saved location for ${asked}.`);
    if (found.length > 1) return nothing(which(found), found);
    const [target] = found;
    if (deps.turn) deps.turn.undone = true;
    const done = (await rpc('hermes_object_undo', { ...scope, p_object_id: target.id, p_sighting_id: target.sightingId })) as {
      status: 'undone' | 'only' | 'changed'; place: string; seenAt: string; reportedBy: string | null;
    };
    if (done.status === 'only') return nothing(`${target.name} has only one saved place. To delete it, send only "forget the ${target.name}".`, [target]);
    if (done.status !== 'undone') return nothing(`${target.name} changed just now. Please look at it again first.`, [target]);
    return { ok: true, kind: 'report', result: `Removed the report "${target.place}". ${describe({ ...target, ...done }, now)}`, ...flag([target]) };
  }

  if (tool === 'nameObject') {
    const other = withoutArticle(clean(params.otherName));
    const plainOther = other.replace(/^my\s+/i, '');
    const otherName = resolveObjectName(keepMine(other, userText), caller.memberName);
    const otherKey = normalizeObjectName(otherName);
    if (!asked || !otherKey) return { ok: false, kind: 'report', result: 'Tell me the object and its other name.' };
    // The model must not invent a name: it decides which object a later report changes.
    if (!mentions(userText, plainOther)) return { ok: false, kind: 'report', result: `Nothing was changed. Tell me the other name for ${asked} yourself.` };
    const key = normalizeObjectName(resolveObjectName(stripScope(asked), caller.memberName));
    const found = pick(asked).filter((o) => namesOf(o).includes(key) || namesOf(o).includes(normalizeObjectName(asked)));
    if (found.length !== 1) {
      return { ok: false, kind: 'report', result: `Nothing was changed. ${found.length ? which(found) : `No saved location for ${asked}. Use its full name.`}`, ...flag(found) };
    }
    const [target] = found;
    // The model can shorten your private "Dana's necklace" to "necklace", which may be the name of a shared one.
    const hidden = objects.filter((o) => o.private && o !== target);
    const maybe = target.private || mentions(userText, `shared ${stripScope(named)}`) ? [] : hidden.filter((o) =>
      namesOf(o).some((n) => covers(words(n), words(key))) || namedInFull(userText, [o], caller.memberName).length > 0);
    if (maybe.length) {
      return { ok: false, kind: 'report', result: `Nothing was changed. Do you mean ${nameList(maybe)}, or "the shared ${target.name}"? Tell me again with that name.`, private: true };
    }
    const remove = params.remove === true;
    if (!remove && !target.private && (soundsSecret(userText) || mentionsGift(`${userText}\n${otherName}`))) {
      return { ok: false, kind: 'report', result: `Nothing was changed. The rest of the family can see ${target.name} and its names, and this sounds private.` };
    }
    const status = await rpc('hermes_object_other_name', { ...scope, p_object_id: target.id, p_normalized_name: otherKey, p_remove: remove });
    const results: Record<string, string> = {
      added: `You can now also call ${target.name} "${otherName}".`,
      removed: `${target.name} is no longer called "${otherName}".`,
      exists: `${target.name} already has the name "${otherName}".`,
      taken: `Nothing was changed. Another object is already called "${otherName}".`,
      full: `Nothing was changed. ${target.name} already has 5 other names.`,
      missing: `Nothing was changed. ${target.name} is not called "${otherName}".`,
    };
    return { ok: status === 'added' || status === 'removed' || status === 'exists', kind: 'report', result: results[String(status)] ?? 'Nothing was changed.', ...flag([target]) };
  }

  return { ok: false, kind: 'report', result: 'Unknown object tool.' };
}
