import fs from 'fs';
import path from 'path';
import type {
  ExternalEvent,
  ExternalTask,
  ExternalTriageItem,
} from '../src/types/aranya.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'microsoft-webhooks.json');

const MAX_STORED_EVENTS = 250;
const MAX_STORED_TASKS = 250;
const MAX_STORED_TRIAGE = 80;
const MAX_PROCESSED_EMAIL_IDS = 500;

export interface EmailWorkerStats {
  lastCheckedIso?: string;
  lastIngestedIso?: string;
  processedEmailCount: number;
  lastRunUpserted: number;
  lastRunDeleted: number;
  lastError?: string;
}

interface WebhookStoreData {
  events: Record<string, ExternalEvent & { updatedAtIso: string }>;
  tasks: Record<string, ExternalTask & { updatedAtIso: string }>;
  triage: Record<string, ExternalTriageItem & { updatedAtIso: string }>;
  processedEmailIds: string[];
  emailWorker: EmailWorkerStats;
  lastReceivedIso?: string;
}

export interface MicrosoftWebhookPayload {
  source?: string;
  action?: string;
  id?: string;
  // Calendar fields
  subject?: string;
  start?: string | { dateTime?: string };
  end?: string | { dateTime?: string };
  location?: string | { displayName?: string };
  isAllDay?: boolean;
  // To-Do fields
  title?: string;
  status?: string;
  dueDate?: string | { dateTime?: string };
  dueDateTime?: string | { dateTime?: string };
  listId?: string;
  listTitle?: string;
  notes?: string;
  body?: string | { content?: string };
  // Mail / optional link fields
  from?: string;
  snippet?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  url?: string;
  webLink?: string;
}

let memoryStore: WebhookStoreData | null = null;

function ensureStoreLoaded(): WebhookStoreData {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<WebhookStoreData>;
      memoryStore = {
        events: parsed.events && typeof parsed.events === 'object' ? parsed.events : {},
        tasks: parsed.tasks && typeof parsed.tasks === 'object' ? parsed.tasks : {},
        triage: parsed.triage && typeof parsed.triage === 'object' ? parsed.triage : {},
        processedEmailIds: Array.isArray(parsed.processedEmailIds)
          ? parsed.processedEmailIds.filter((id): id is string => typeof id === 'string').slice(-MAX_PROCESSED_EMAIL_IDS)
          : [],
        emailWorker: {
          lastCheckedIso: typeof parsed.emailWorker?.lastCheckedIso === 'string' ? parsed.emailWorker.lastCheckedIso : undefined,
          lastIngestedIso: typeof parsed.emailWorker?.lastIngestedIso === 'string' ? parsed.emailWorker.lastIngestedIso : undefined,
          processedEmailCount: typeof parsed.emailWorker?.processedEmailCount === 'number' ? parsed.emailWorker.processedEmailCount : 0,
          lastRunUpserted: typeof parsed.emailWorker?.lastRunUpserted === 'number' ? parsed.emailWorker.lastRunUpserted : 0,
          lastRunDeleted: typeof parsed.emailWorker?.lastRunDeleted === 'number' ? parsed.emailWorker.lastRunDeleted : 0,
          lastError: typeof parsed.emailWorker?.lastError === 'string' ? parsed.emailWorker.lastError : undefined,
        },
        lastReceivedIso: typeof parsed.lastReceivedIso === 'string' ? parsed.lastReceivedIso : undefined,
      };
      return memoryStore;
    }
  } catch {
    // Fallback to clean empty store if file is unreadable
  }
  memoryStore = {
    events: {},
    tasks: {},
    triage: {},
    processedEmailIds: [],
    emailWorker: {
      processedEmailCount: 0,
      lastRunUpserted: 0,
      lastRunDeleted: 0,
    },
  };
  return memoryStore;
}

function persistStore(store: WebhookStoreData): void {
  try {
    if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
      return;
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Keep operating cleanly in memory if filesystem is read-only
  }
}

function pruneRecordMap<T extends { updatedAtIso: string }>(
  map: Record<string, T>,
  maxItems: number
): void {
  const keys = Object.keys(map);
  if (keys.length <= maxItems) return;
  keys.sort((a, b) => map[a].updatedAtIso.localeCompare(map[b].updatedAtIso));
  const toRemove = keys.length - maxItems;
  for (let i = 0; i < toRemove; i++) {
    delete map[keys[i]];
  }
}

function extractIsoString(val: string | { dateTime?: string } | undefined): string | undefined {
  const raw = typeof val === 'string' ? val.trim() : val?.dateTime?.trim();
  if (!raw) return undefined;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    // Keep ISO-like prefix if provided (e.g. YYYY-MM-DD)
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      return raw.length === 10 ? `${raw}T09:00:00Z` : raw;
    }
    return undefined;
  }
  return parsed.toISOString();
}

function extractLocation(val: string | { displayName?: string } | undefined): string | undefined {
  const raw = typeof val === 'string' ? val.trim() : val?.displayName?.trim();
  return raw ? raw.slice(0, 200) : undefined;
}

function extractNotes(
  notes: string | undefined,
  body: string | { content?: string } | undefined
): string | undefined {
  const raw =
    typeof notes === 'string' && notes.trim()
      ? notes.trim()
      : typeof body === 'string' && body.trim()
        ? body.trim()
        : typeof body === 'object' && body?.content?.trim()
          ? body.content.trim()
          : undefined;
  return raw ? raw.slice(0, 500) : undefined;
}

function extractSafeHttpUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function normalizeSource(rawSource: string | undefined): 'outlook_calendar' | 'microsoft_todo' | 'outlook_mail' | null {
  if (!rawSource || typeof rawSource !== 'string') return null;
  const s = rawSource.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'outlook_calendar' || s === 'calendar' || s === 'outlook_event' || s === 'outlook') {
    return 'outlook_calendar';
  }
  if (s === 'microsoft_todo' || s === 'todo' || s === 'to_do' || s === 'ms_todo' || s === 'tasks') {
    return 'microsoft_todo';
  }
  if (s === 'outlook_mail' || s === 'mail' || s === 'email') {
    return 'outlook_mail';
  }
  return null;
}

function isDeleteAction(action: string | undefined): boolean {
  if (!action || typeof action !== 'string') return false;
  const normalized = action.trim().toLowerCase();
  return normalized === 'deleted' || normalized === 'delete' || normalized === 'removed' || normalized === 'remove';
}

export function upsertMicrosoftWebhookItem(payload: MicrosoftWebhookPayload): {
  ok: true;
  source: 'outlook_calendar' | 'microsoft_todo' | 'outlook_mail';
  operation: 'upserted' | 'deleted';
  id: string;
} | {
  ok: false;
  error: string;
} {
  const source = normalizeSource(payload.source);
  if (!source) {
    return {
      ok: false,
      error: 'Invalid or missing "source". Expected "outlook_calendar", "microsoft_todo", or "outlook_mail".',
    };
  }

  const externalId = typeof payload.id === 'string' ? payload.id.trim().slice(0, 240) : '';
  if (!externalId) {
    return {
      ok: false,
      error: 'Missing required Microsoft "id" field for deduplicated upsert.',
    };
  }

  const store = ensureStoreLoaded();
  const nowIso = new Date().toISOString();
  store.lastReceivedIso = nowIso;

  if (isDeleteAction(payload.action)) {
    if (source === 'outlook_calendar') {
      delete store.events[externalId];
    } else if (source === 'microsoft_todo') {
      delete store.tasks[externalId];
    } else {
      delete store.triage[externalId];
    }
    persistStore(store);
    return { ok: true, source, operation: 'deleted', id: externalId };
  }

  if (source === 'outlook_calendar') {
    const title = (payload.subject || payload.title || 'Outlook Event').trim().slice(0, 240);
    const startIso = extractIsoString(payload.start);
    if (!startIso) {
      return {
        ok: false,
        error: 'Calendar webhook requires a valid ISO "start" timestamp.',
      };
    }
    const endIso = extractIsoString(payload.end) || startIso;
    store.events[externalId] = {
      id: externalId,
      source: 'outlook-calendar',
      title: title || 'Outlook Event',
      startIso,
      endIso,
      allDay: Boolean(payload.isAllDay),
      location: extractLocation(payload.location),
      url: extractSafeHttpUrl(payload.url || payload.webLink),
      updatedAtIso: nowIso,
    };
    pruneRecordMap(store.events, MAX_STORED_EVENTS);
    persistStore(store);
    return { ok: true, source, operation: 'upserted', id: externalId };
  }

  if (source === 'microsoft_todo') {
    const title = (payload.title || payload.subject || 'Microsoft To-Do Task').trim().slice(0, 240);
    const rawStatus = (payload.status || '').trim().toLowerCase();
    const status: 'todo' | 'done' =
      rawStatus === 'completed' || rawStatus === 'done' ? 'done' : 'todo';
    const dueIso = extractIsoString(payload.dueDate || payload.dueDateTime);
    store.tasks[externalId] = {
      id: externalId,
      source: 'microsoft-todo',
      listId: (payload.listId || 'power-automate').trim().slice(0, 120),
      listTitle: (payload.listTitle || 'Microsoft To-Do').trim().slice(0, 120),
      title: title || 'Microsoft To-Do Task',
      status,
      dueDate: dueIso ? dueIso.slice(0, 10) : undefined,
      notes: extractNotes(payload.notes, payload.body),
      url: extractSafeHttpUrl(payload.url || payload.webLink),
      updatedAtIso: nowIso,
    };
    pruneRecordMap(store.tasks, MAX_STORED_TASKS);
    persistStore(store);
    return { ok: true, source, operation: 'upserted', id: externalId };
  }

  // outlook_mail optional support
  const mailTitle = (payload.subject || payload.title || '(No Subject)').trim().slice(0, 240);
  store.triage[externalId] = {
    id: externalId,
    source: 'outlook-mail',
    title: mailTitle,
    subtitle: (payload.from || 'Outlook').trim().slice(0, 140),
    snippet: (payload.snippet || payload.bodyPreview || '').trim().slice(0, 240) || undefined,
    timestampIso: extractIsoString(payload.receivedDateTime) || nowIso,
    url: extractSafeHttpUrl(payload.url || payload.webLink),
    urgency: 'normal',
    updatedAtIso: nowIso,
  };
  pruneRecordMap(store.triage, MAX_STORED_TRIAGE);
  persistStore(store);
  return { ok: true, source, operation: 'upserted', id: externalId };
}

export function updateLocalWebhookTaskStatus(taskId: string, status: 'todo' | 'done'): boolean {
  const store = ensureStoreLoaded();
  const existing = store.tasks[taskId];
  if (!existing) return false;
  existing.status = status;
  existing.updatedAtIso = new Date().toISOString();
  persistStore(store);
  return true;
}

export function hasProcessedEmailId(messageId: string): boolean {
  const store = ensureStoreLoaded();
  return store.processedEmailIds.includes(messageId);
}

export function markProcessedEmailIds(messageIds: string[]): void {
  if (messageIds.length === 0) return;
  const store = ensureStoreLoaded();
  const seen = new Set(store.processedEmailIds);
  let newlyAdded = 0;
  for (const id of messageIds) {
    if (!seen.has(id)) {
      seen.add(id);
      store.processedEmailIds.push(id);
      newlyAdded++;
    }
  }
  if (store.processedEmailIds.length > MAX_PROCESSED_EMAIL_IDS) {
    store.processedEmailIds = store.processedEmailIds.slice(-MAX_PROCESSED_EMAIL_IDS);
  }
  store.emailWorker.processedEmailCount += newlyAdded;
  if (newlyAdded > 0) {
    store.emailWorker.lastIngestedIso = new Date().toISOString();
  }
  persistStore(store);
}

export function recordEmailWorkerRun(stats: {
  checkedAtIso: string;
  upserted: number;
  deleted: number;
  error?: string;
}): void {
  const store = ensureStoreLoaded();
  store.emailWorker.lastCheckedIso = stats.checkedAtIso;
  store.emailWorker.lastRunUpserted = stats.upserted;
  store.emailWorker.lastRunDeleted = stats.deleted;
  store.emailWorker.lastError = stats.error;
  if (stats.upserted > 0 || stats.deleted > 0) {
    store.emailWorker.lastIngestedIso = stats.checkedAtIso;
  }
  persistStore(store);
}

export function getEmailWorkerStats(): EmailWorkerStats {
  const store = ensureStoreLoaded();
  return { ...store.emailWorker };
}

export function getMicrosoftWebhookFeed(): {
  events: ExternalEvent[];
  tasks: ExternalTask[];
  triage: ExternalTriageItem[];
  lastReceivedIso?: string;
  emailWorker: EmailWorkerStats;
} {
  const store = ensureStoreLoaded();
  return {
    events: Object.values(store.events).map(({ updatedAtIso: _u, ...ev }) => ev),
    tasks: Object.values(store.tasks).map(({ updatedAtIso: _u, ...t }) => t),
    triage: Object.values(store.triage).map(({ updatedAtIso: _u, ...m }) => m),
    lastReceivedIso: store.lastReceivedIso,
    emailWorker: { ...store.emailWorker },
  };
}
