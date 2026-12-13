import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import mammoth from 'mammoth';
import { extractPdfNoteContent } from './pdfExtract.ts';
import {
  decryptJsonPayload,
  encryptJsonPayload,
  getAppOrigin,
  requireFirebaseAuth,
  validateCanvasBaseUrl,
  validatePowerAutomateUrl,
  verifyWebhookSecret,
  type AuthenticatedRequest,
} from './security.ts';
import {
  getMicrosoftWebhookFeed,
  updateLocalWebhookTaskStatus,
  upsertMicrosoftWebhookItem,
  type MicrosoftWebhookPayload,
} from './microsoftWebhooks.ts';
import {
  INBOUND_SYNC_SUBJECT_TAG,
  OUTBOUND_EVENT_SUBJECT_TAG,
  OUTBOUND_TODO_SUBJECT_TAG,
  sendOutlookSyncEmailViaGmail,
  syncOutlookEmailsFromGmail,
  validateEmailAddress,
} from './gmailOutlookBridge.ts';
import { parseIcsCalendar } from './icsParser.ts';
import type {
  CanvasCourseSummary,
  DriveFileItem,
  ExternalEvent,
  ExternalTask,
  ExternalTriageItem,
  IntegrationsFeedResponse,
} from '../src/types/aranya.ts';

const MS_COOKIE_NAME = 'aranya_ms_session';
const MS_STATE_COOKIE = 'aranya_ms_state';

/**
 * Extracts the Google Workspace OAuth access token from the request.
 * Uses X-Aranya-Google-Token because Google Cloud's frontend proxy (GFE)
 * strips X-Google-* headers from external requests in deployed environments.
 * Falls back to X-Google-Access-Token for local/legacy callers.
 */
export function extractGoogleAccessToken(req: Request): string | null {
  const raw =
    req.headers['x-aranya-google-token'] ?? req.headers['x-google-access-token'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 10 ? trimmed : null;
}

interface MicrosoftSessionToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  userEmail?: string;
}

const COOKIE_BASE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  partitioned: true,
  path: '/',
};

function getMicrosoftConfig() {
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() || '';
  const tenantId = process.env.MICROSOFT_TENANT_ID?.trim() || 'common';
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    tenantId,
  };
}

function getMicrosoftWebhookConfig() {
  const secret = process.env.MICROSOFT_WEBHOOK_SECRET?.trim() || '';
  const rawTodoUrl = process.env.POWER_AUTOMATE_TODO_WEBHOOK_URL?.trim() || '';
  const rawCalUrl = process.env.POWER_AUTOMATE_CALENDAR_WEBHOOK_URL?.trim() || '';
  const todoUrl = rawTodoUrl ? validatePowerAutomateUrl(rawTodoUrl) : null;
  const calendarUrl = rawCalUrl ? validatePowerAutomateUrl(rawCalUrl) : null;
  return {
    secret,
    secretConfigured: Boolean(secret),
    todoUrl,
    calendarUrl,
    todoConfigured: Boolean(todoUrl),
    calendarConfigured: Boolean(calendarUrl),
    anyConfigured: Boolean(secret || todoUrl || calendarUrl),
  };
}

function getCanvasConfig() {
  const rawBase = process.env.CANVAS_BASE_URL?.trim() || '';
  const token = process.env.CANVAS_ACCESS_TOKEN?.trim() || '';
  const validatedBase = rawBase ? validateCanvasBaseUrl(rawBase) : null;
  return {
    configured: Boolean(validatedBase && token),
    baseUrl: validatedBase,
    token,
  };
}

async function getValidMicrosoftToken(
  req: Request,
  res: Response
): Promise<MicrosoftSessionToken | null> {
  const rawCookie = req.cookies?.[MS_COOKIE_NAME];
  if (!rawCookie || typeof rawCookie !== 'string') return null;

  const session = decryptJsonPayload<MicrosoftSessionToken>(rawCookie);
  if (!session?.accessToken) return null;

  // Still valid with 2-minute buffer
  if (Date.now() < session.expiresAt - 120_000) {
    return session;
  }

  // Attempt refresh
  const msCfg = getMicrosoftConfig();
  if (!session.refreshToken || !msCfg.configured) return null;

  try {
    const body = new URLSearchParams({
      client_id: msCfg.clientId,
      client_secret: msCfg.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      scope: 'offline_access User.Read Calendars.ReadWrite Tasks.ReadWrite Mail.Read',
    });
    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(msCfg.tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      }
    );
    if (!tokenRes.ok) return null;
    const data = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    const refreshed: MicrosoftSessionToken = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || session.refreshToken,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
      userEmail: session.userEmail,
    };
    res.cookie(MS_COOKIE_NAME, encryptJsonPayload(refreshed), {
      ...COOKIE_BASE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return refreshed;
  } catch {
    return null;
  }
}

async function parseGoogleApiError(label: string, r: globalThis.Response): Promise<never> {
  let detail = '';
  try {
    const body = (await r.json()) as { error?: { message?: string } };
    if (body?.error?.message) {
      detail = body.error.message;
    }
  } catch {
    // Ignore non-JSON error body
  }
  const err = new Error(
    `${label} (${r.status})${detail ? `: ${detail.slice(0, 140)}` : ''}`
  ) as Error & { status?: number };
  err.status = r.status;
  throw err;
}

// --- Google Workspace Adapter ---
async function readGoogleApiError(service: string, r: globalThis.Response): Promise<Error> {
  let detail = '';
  try {
    const text = await r.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string };
        if (typeof parsed.error === 'string') {
          detail = parsed.error;
        } else if (parsed.error?.message) {
          detail = parsed.error.message;
        } else {
          detail = text.slice(0, 200);
        }
      } catch {
        detail = text.slice(0, 200);
      }
    }
  } catch {
    // ignore body read error
  }
  const err = new Error(`${service} (${r.status})${detail ? `: ${detail}` : ''}`);
  (err as Error & { status?: number; detail?: string }).status = r.status;
  (err as Error & { status?: number; detail?: string }).detail = detail;
  return err;
}

export async function fetchGoogleFeed(googleAccessToken: string): Promise<{
  events: ExternalEvent[];
  tasks: ExternalTask[];
  triage: ExternalTriageItem[];
  driveFiles: DriveFileItem[];
  allFailed?: boolean;
  expired?: boolean;
  error?: string;
}> {
  const headers = { Authorization: `Bearer ${googleAccessToken}` };
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const inTenDays = new Date(startOfDay.getTime() + 10 * 24 * 60 * 60 * 1000);

  const [calResult, tasksResult, gmailResult, driveResult] = await Promise.allSettled([
    fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(
        startOfDay.toISOString()
      )}&timeMax=${encodeURIComponent(
        inTenDays.toISOString()
      )}&singleEvents=true&orderBy=startTime&maxResults=35`,
      { headers }
    ).then(async (r) => {
      if (!r.ok) throw await readGoogleApiError('Calendar', r);
      return r.json();
    }),
    fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=6', {
      headers,
    }).then(async (r) => {
      if (!r.ok) throw await readGoogleApiError('Tasks', r);
      const listsData = (await r.json()) as {
        items?: { id: string; title: string }[];
      };
      const lists = listsData.items || [];
      const perList = await Promise.allSettled(
        lists.slice(0, 4).map(async (list) => {
          const tr = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
              list.id
            )}/tasks?showCompleted=true&maxResults=25`,
            { headers }
          );
          if (!tr.ok) return [];
          const td = (await tr.json()) as {
            items?: {
              id: string;
              title?: string;
              status?: string;
              due?: string;
              notes?: string;
              webViewLink?: string;
            }[];
          };
          return (td.items || [])
            .filter((t) => Boolean(t.title))
            .map<ExternalTask>((t) => ({
              id: t.id,
              source: 'google-tasks',
              listId: list.id,
              listTitle: list.title,
              title: t.title || 'Untitled Task',
              status: t.status === 'completed' ? 'done' : 'todo',
              dueDate: t.due ? t.due.slice(0, 10) : undefined,
              notes: t.notes,
              url: t.webViewLink,
            }));
        })
      );
      return perList.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
    }),
    fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(
        `(is:starred OR is:important) is:unread -subject:"${INBOUND_SYNC_SUBJECT_TAG}" -subject:"${OUTBOUND_TODO_SUBJECT_TAG}" -subject:"${OUTBOUND_EVENT_SUBJECT_TAG}"`
      )}&maxResults=6`,
      { headers }
    ).then(async (r) => {
      if (!r.ok) throw await readGoogleApiError('Gmail', r);
      const list = (await r.json()) as { messages?: { id: string }[] };
      const msgs = list.messages || [];
      const details = await Promise.allSettled(
        msgs.map(async (m) => {
          const dr = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
              m.id
            )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers }
          );
          if (!dr.ok) return null;
          const d = (await dr.json()) as {
            id: string;
            snippet?: string;
            internalDate?: string;
            payload?: { headers?: { name: string; value: string }[] };
          };
          const hList = d.payload?.headers || [];
          const subject =
            hList.find((h) => h.name.toLowerCase() === 'subject')?.value || '(No Subject)';
          const from = hList.find((h) => h.name.toLowerCase() === 'from')?.value || 'Gmail';
          const cleanFrom = from.replace(/<[^>]+>/g, '').replace(/"/g, '').trim();
          const ts = d.internalDate
            ? new Date(Number(d.internalDate)).toISOString()
            : new Date().toISOString();
          const item: ExternalTriageItem = {
            id: d.id,
            source: 'gmail',
            title: subject,
            subtitle: cleanFrom,
            snippet: d.snippet,
            timestampIso: ts,
            url: `https://mail.google.com/mail/u/0/#inbox/${d.id}`,
            urgency: 'normal',
          };
          return item;
        })
      );
      return details
        .map((d): ExternalTriageItem | null => (d.status === 'fulfilled' ? d.value : null))
        .filter((x): x is ExternalTriageItem => x !== null);
    }),
    fetch(
      `https://www.googleapis.com/drive/v3/files?pageSize=18&orderBy=modifiedTime desc&q=${encodeURIComponent(
        'trashed = false'
      )}&fields=files(id,name,mimeType,webViewLink,modifiedTime)`,
      { headers }
    ).then(async (r) => {
      if (!r.ok) throw await readGoogleApiError('Drive', r);
      const d = (await r.json()) as { files?: DriveFileItem[] };
      return (d.files || []).filter((f) => Boolean(f.id && f.name && f.webViewLink));
    }),
  ]);

  const errors: string[] = [];
  const errorDetails: { service: string; status?: number; message: string }[] = [];
  const recordFailure = (service: string, reason: unknown) => {
    errors.push(service);
    const err = reason as { status?: number; message?: string } | undefined;
    errorDetails.push({
      service,
      status: err?.status,
      message: err?.message || service,
    });
  };

  const events: ExternalEvent[] = [];
  if (calResult.status === 'fulfilled') {
    const items = (calResult.value as {
      items?: {
        id: string;
        summary?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        location?: string;
        htmlLink?: string;
      }[];
    }).items || [];
    for (const ev of items) {
      const startIso = ev.start?.dateTime || (ev.start?.date ? `${ev.start.date}T09:00:00Z` : '');
      const endIso = ev.end?.dateTime || (ev.end?.date ? `${ev.end.date}T10:00:00Z` : startIso);
      if (!startIso) continue;
      events.push({
        id: ev.id,
        source: 'google-calendar',
        title: ev.summary || 'Untitled Event',
        startIso,
        endIso,
        allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
        location: ev.location,
        url: ev.htmlLink,
      });
    }
  } else {
    recordFailure('Calendar', calResult.reason);
  }

  const tasks = tasksResult.status === 'fulfilled' ? tasksResult.value : [];
  if (tasksResult.status === 'rejected') recordFailure('Tasks', tasksResult.reason);

  const triage = gmailResult.status === 'fulfilled' ? gmailResult.value : [];
  if (gmailResult.status === 'rejected') recordFailure('Gmail', gmailResult.reason);

  const driveFiles = driveResult.status === 'fulfilled' ? driveResult.value : [];
  if (driveResult.status === 'rejected') recordFailure('Drive', driveResult.reason);

  if (errorDetails.length > 0) {
    console.error('[Google Feed Sync Error]', errorDetails.map((d) => d.message).join(' | '));
  }

  const allFailed = errors.length === 4;
  const any401 = errorDetails.some((d) => d.status === 401);
  const expired = allFailed && any401;

  return {
    events,
    tasks,
    triage,
    driveFiles,
    allFailed,
    expired,
    error: allFailed
      ? expired
        ? 'Google session expired — reconnect Google Suite to refresh.'
        : `Google API access failed: ${errorDetails[0]?.message || 'Check API permissions and scopes.'}`
      : errors.length > 0
        ? `Partial Google sync (${errorDetails.map((d) => d.message).join('; ')})`
        : undefined,
  };
}

// --- Microsoft Graph Adapter (Outlook + Microsoft To-Do) ---
async function fetchMicrosoftFeed(accessToken: string): Promise<{
  events: ExternalEvent[];
  tasks: ExternalTask[];
  triage: ExternalTriageItem[];
  error?: string;
}> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 10 * 24 * 60 * 60 * 1000);

  const [calRes, todoRes, mailRes] = await Promise.allSettled([
    fetch(
      `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(
        start.toISOString()
      )}&endDateTime=${encodeURIComponent(end.toISOString())}&$top=30&$orderby=start/dateTime`,
      { headers }
    ).then(async (r) => {
      if (!r.ok) throw new Error(`Outlook Calendar ${r.status}`);
      return r.json();
    }),
    fetch('https://graph.microsoft.com/v1.0/me/todo/lists?$top=5', { headers }).then(async (r) => {
      if (!r.ok) throw new Error(`To-Do ${r.status}`);
      const lists = ((await r.json()) as { value?: { id: string; displayName: string }[] }).value || [];
      const perList = await Promise.allSettled(
        lists.slice(0, 4).map(async (list) => {
          const tr = await fetch(
            `https://graph.microsoft.com/v1.0/me/todo/lists/${encodeURIComponent(
              list.id
            )}/tasks?$top=25`,
            { headers }
          );
          if (!tr.ok) return [];
          const td = (await tr.json()) as {
            value?: {
              id: string;
              title: string;
              status: string;
              dueDateTime?: { dateTime: string };
              body?: { content?: string };
            }[];
          };
          return (td.value || []).map<ExternalTask>((t) => ({
            id: t.id,
            source: 'microsoft-todo',
            listId: list.id,
            listTitle: list.displayName,
            title: t.title,
            status: t.status === 'completed' ? 'done' : 'todo',
            dueDate: t.dueDateTime?.dateTime?.slice(0, 10),
            notes: t.body?.content?.slice(0, 300),
          }));
        })
      );
      return perList.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
    }),
    fetch(
      "https://graph.microsoft.com/v1.0/me/messages?$filter=isRead eq false&$top=6&$select=id,subject,from,receivedDateTime,bodyPreview,webLink",
      { headers }
    ).then(async (r) => {
      if (!r.ok) throw new Error(`Outlook Mail ${r.status}`);
      return r.json();
    }),
  ]);

  const events: ExternalEvent[] = [];
  if (calRes.status === 'fulfilled') {
    const rows =
      (calRes.value as {
        value?: {
          id: string;
          subject?: string;
          start?: { dateTime: string };
          end?: { dateTime: string };
          isAllDay?: boolean;
          location?: { displayName?: string };
          webLink?: string;
        }[];
      }).value || [];
    for (const ev of rows) {
      if (!ev.start?.dateTime) continue;
      events.push({
        id: ev.id,
        source: 'outlook-calendar',
        title: ev.subject || 'Outlook Event',
        startIso: ev.start.dateTime.endsWith('Z') ? ev.start.dateTime : `${ev.start.dateTime}Z`,
        endIso: ev.end?.dateTime
          ? ev.end.dateTime.endsWith('Z')
            ? ev.end.dateTime
            : `${ev.end.dateTime}Z`
          : ev.start.dateTime,
        allDay: Boolean(ev.isAllDay),
        location: ev.location?.displayName,
        url: ev.webLink,
      });
    }
  }

  const tasks = todoRes.status === 'fulfilled' ? todoRes.value : [];
  const triage: ExternalTriageItem[] = [];
  if (mailRes.status === 'fulfilled') {
    const rows =
      (mailRes.value as {
        value?: {
          id: string;
          subject?: string;
          from?: { emailAddress?: { name?: string; address?: string } };
          receivedDateTime?: string;
          bodyPreview?: string;
          webLink?: string;
        }[];
      }).value || [];
    for (const m of rows) {
      triage.push({
        id: m.id,
        source: 'outlook-mail',
        title: m.subject || '(No Subject)',
        subtitle: m.from?.emailAddress?.name || m.from?.emailAddress?.address || 'Outlook',
        snippet: m.bodyPreview?.slice(0, 180),
        timestampIso: m.receivedDateTime || new Date().toISOString(),
        url: m.webLink,
        urgency: 'normal',
      });
    }
  }

  const failedAll =
    calRes.status === 'rejected' && todoRes.status === 'rejected' && mailRes.status === 'rejected';
  return {
    events,
    tasks,
    triage,
    error: failedAll ? 'Microsoft 365 token expired — reconnect Outlook & To-Do.' : undefined,
  };
}

// --- Canvas LMS Adapter ---
async function fetchCanvasFeed(
  baseUrl: string,
  token: string
): Promise<{
  courses: CanvasCourseSummary[];
  events: ExternalEvent[];
  tasks: ExternalTask[];
  triage: ExternalTriageItem[];
  error?: string;
}> {
  const headers = { Authorization: `Bearer ${token}` };
  const [coursesRes, todoRes, upcomingRes] = await Promise.allSettled([
    fetch(`${baseUrl}/api/v1/courses?enrollment_state=active&per_page=25`, { headers }).then(
      async (r) => {
        if (!r.ok) throw new Error(`Canvas courses ${r.status}`);
        return r.json();
      }
    ),
    fetch(`${baseUrl}/api/v1/users/self/todo?per_page=25`, { headers }).then(async (r) => {
      if (!r.ok) throw new Error(`Canvas todo ${r.status}`);
      return r.json();
    }),
    fetch(`${baseUrl}/api/v1/users/self/upcoming_events?per_page=25`, { headers }).then(
      async (r) => {
        if (!r.ok) throw new Error(`Canvas upcoming ${r.status}`);
        return r.json();
      }
    ),
  ]);

  const courses: CanvasCourseSummary[] = [];
  const courseMap = new Map<number, string>();
  if (coursesRes.status === 'fulfilled' && Array.isArray(coursesRes.value)) {
    for (const c of coursesRes.value as {
      id: number;
      name?: string;
      course_code?: string;
    }[]) {
      if (!c.name) continue;
      const code = c.course_code || `COURSE-${c.id}`;
      courseMap.set(c.id, code);
      courses.push({
        id: String(c.id),
        name: c.name,
        courseCode: code,
      });
    }
  }

  const tasks: ExternalTask[] = [];
  const triage: ExternalTriageItem[] = [];
  const nowMs = Date.now();
  const seventyTwoHours = 72 * 60 * 60 * 1000;

  if (todoRes.status === 'fulfilled' && Array.isArray(todoRes.value)) {
    for (const item of todoRes.value as {
      context_name?: string;
      course_id?: number;
      html_url?: string;
      assignment?: {
        id: number;
        name: string;
        due_at?: string;
        points_possible?: number;
      };
    }[]) {
      if (!item.assignment) continue;
      const dueAt = item.assignment.due_at;
      const courseLabel =
        (item.course_id ? courseMap.get(item.course_id) : undefined) || item.context_name || 'Canvas';
      tasks.push({
        id: String(item.assignment.id),
        source: 'canvas',
        listId: String(item.course_id || 'canvas'),
        listTitle: courseLabel,
        title: item.assignment.name,
        status: 'todo',
        dueDate: dueAt ? dueAt.slice(0, 10) : undefined,
        url: item.html_url,
        courseLabel,
      });

      if (dueAt) {
        const dueMs = new Date(dueAt).getTime();
        if (dueMs - nowMs <= seventyTwoHours) {
          triage.push({
            id: `canvas-${item.assignment.id}`,
            source: 'canvas',
            title: item.assignment.name,
            subtitle: courseLabel,
            snippet: item.assignment.points_possible
              ? `${item.assignment.points_possible} pts`
              : 'Assignment due',
            timestampIso: dueAt,
            url: item.html_url,
            urgency: dueMs < nowMs ? 'overdue' : 'soon',
          });
        }
      }
    }
  }

  const events: ExternalEvent[] = [];
  if (upcomingRes.status === 'fulfilled' && Array.isArray(upcomingRes.value)) {
    for (const ev of upcomingRes.value as {
      id: string | number;
      title?: string;
      start_at?: string;
      end_at?: string;
      html_url?: string;
      context_name?: string;
    }[]) {
      if (!ev.title || !ev.start_at) continue;
      events.push({
        id: String(ev.id),
        source: 'canvas',
        title: ev.title,
        startIso: ev.start_at,
        endIso: ev.end_at || ev.start_at,
        url: ev.html_url,
        courseLabel: ev.context_name,
      });
    }
  }

  const failedAll =
    coursesRes.status === 'rejected' &&
    todoRes.status === 'rejected' &&
    upcomingRes.status === 'rejected';
  return {
    courses,
    events,
    tasks,
    triage,
    error: failedAll ? 'Could not reach Canvas API — verify CANVAS_BASE_URL and token.' : undefined,
  };
}

export function createIntegrationsRouter() {
  const router = express.Router();

  // --- Unified Normalized Feed ---
  router.get(
    '/api/integrations/feed',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);

      const msCfg = getMicrosoftConfig();
      const msWebhookCfg = getMicrosoftWebhookConfig();
      const envSchoolEmail = validateEmailAddress(process.env.SCHOOL_SYNC_EMAIL) || undefined;
      const msSession = msCfg.configured ? await getValidMicrosoftToken(req, res) : null;
      const canvasCfg = getCanvasConfig();
      const origin = getAppOrigin(req);

      const [googleRes, _emailSyncRes, msRes, canvasRes] = await Promise.all([
        googleToken
          ? fetchGoogleFeed(googleToken)
          : Promise.resolve<{
            events: ExternalEvent[];
            tasks: ExternalTask[];
            triage: ExternalTriageItem[];
            driveFiles: DriveFileItem[];
            allFailed?: boolean;
            expired?: boolean;
            error?: string;
          }>({ events: [], tasks: [], triage: [], driveFiles: [] }),
        googleToken
          ? syncOutlookEmailsFromGmail(googleToken, { minIntervalMs: 12_000 })
          : Promise.resolve(null),
        msSession
          ? fetchMicrosoftFeed(msSession.accessToken)
          : Promise.resolve<{
            events: ExternalEvent[];
            tasks: ExternalTask[];
            triage: ExternalTriageItem[];
            error?: string;
          }>({ events: [], tasks: [], triage: [] }),
        canvasCfg.configured && canvasCfg.baseUrl
          ? fetchCanvasFeed(canvasCfg.baseUrl, canvasCfg.token)
          : Promise.resolve<{
            courses: CanvasCourseSummary[];
            events: ExternalEvent[];
            tasks: ExternalTask[];
            triage: ExternalTriageItem[];
            error?: string;
          }>({ courses: [], events: [], tasks: [], triage: [] }),
      ]);

      // Read Microsoft store AFTER Gmail [OUTLOOK-SYNC] worker completes so newly ingested items appear immediately
      const msWebhookFeed = getMicrosoftWebhookFeed();

      // Deduplicate Microsoft events/tasks by ID when combining Email Bridge, Webhooks & Graph OAuth
      const mergedMsEventsMap = new Map<string, ExternalEvent>();
      for (const ev of msRes.events) mergedMsEventsMap.set(ev.id, ev);
      for (const ev of msWebhookFeed.events) mergedMsEventsMap.set(ev.id, ev);

      const mergedMsTasksMap = new Map<string, ExternalTask>();
      for (const t of msRes.tasks) mergedMsTasksMap.set(t.id, t);
      for (const t of msWebhookFeed.tasks) mergedMsTasksMap.set(t.id, t);

      const mergedMsTriageMap = new Map<string, ExternalTriageItem>();
      for (const m of msRes.triage) mergedMsTriageMap.set(m.id, m);
      for (const m of msWebhookFeed.triage) mergedMsTriageMap.set(m.id, m);

      const msEvents = Array.from(mergedMsEventsMap.values());
      const msTasks = Array.from(mergedMsTasksMap.values());
      const msTriage = Array.from(mergedMsTriageMap.values());

      const syncedAtIso = new Date().toISOString();
      const googleConnected = Boolean(
        googleToken && !googleRes.allFailed && !googleRes.expired
      );
      const msConnected = Boolean(
        googleConnected ||
        (msSession && !msRes.error) ||
        msWebhookCfg.secretConfigured ||
        msWebhookFeed.events.length > 0 ||
        msWebhookFeed.tasks.length > 0
      );

      const payload: IntegrationsFeedResponse = {
        syncedAtIso,
        health: {
          google: {
            configured: true,
            connected: googleConnected,
            error: googleRes.error,
            lastSyncedIso: googleToken ? syncedAtIso : undefined,
          },
          microsoft: {
            configured: true,
            connected: msConnected,
            error: msWebhookFeed.emailWorker.lastError || (msSession ? msRes.error : undefined),
            lastSyncedIso:
              msWebhookFeed.emailWorker.lastCheckedIso ||
              msWebhookFeed.lastReceivedIso ||
              (msSession ? syncedAtIso : undefined),
          },
          canvas: {
            configured: canvasCfg.configured,
            connected: Boolean(canvasCfg.configured && !canvasRes.error),
            error: canvasRes.error,
            lastSyncedIso: canvasCfg.configured ? syncedAtIso : undefined,
          },
          gemini: {
            configured: Boolean(process.env.GEMINI_API_KEY),
            connected: Boolean(process.env.GEMINI_API_KEY),
            lastSyncedIso: syncedAtIso,
          },
        },
        events: [...googleRes.events, ...msEvents, ...canvasRes.events].sort((a, b) =>
          a.startIso.localeCompare(b.startIso)
        ),
        tasks: [...googleRes.tasks, ...msTasks, ...canvasRes.tasks],
        triage: [...canvasRes.triage, ...googleRes.triage, ...msTriage].sort((a, b) =>
          b.timestampIso.localeCompare(a.timestampIso)
        ),
        driveFiles: googleRes.driveFiles,
        canvasCourses: canvasRes.courses,
        setupInfo: {
          microsoftCallbackUrl: `${origin}/auth/microsoft/callback`,
          microsoftWebhook: {
            inboundEndpointUrl: `${origin}/api/webhooks/microsoft`,
            webhookSecretConfigured: msWebhookCfg.secretConfigured,
            outboundTodoConfigured: msWebhookCfg.todoConfigured,
            outboundCalendarConfigured: msWebhookCfg.calendarConfigured,
            syncedEventCount: msWebhookFeed.events.length,
            syncedTaskCount: msWebhookFeed.tasks.length,
            lastReceivedIso: msWebhookFeed.lastReceivedIso,
          },
          microsoftEmailBridge: {
            gmailReceiverEmail: req.firebaseEmail || 'your-personal-gmail@gmail.com',
            envSchoolEmail,
            inboundSubjectTag: INBOUND_SYNC_SUBJECT_TAG,
            outboundTodoSubjectTag: OUTBOUND_TODO_SUBJECT_TAG,
            outboundEventSubjectTag: OUTBOUND_EVENT_SUBJECT_TAG,
            syncedEventCount: msWebhookFeed.events.length,
            syncedTaskCount: msWebhookFeed.tasks.length,
            processedEmailCount: msWebhookFeed.emailWorker.processedEmailCount,
            lastCheckedIso: msWebhookFeed.emailWorker.lastCheckedIso,
            lastIngestedIso: msWebhookFeed.emailWorker.lastIngestedIso,
            lastError: msWebhookFeed.emailWorker.lastError,
          },
        },
      };

      res.json(payload);
    }
  );

  // --- Inbound Microsoft Power Automate Webhook (School -> Aranya) ---
  // Verified by timing-safe comparison against MICROSOFT_WEBHOOK_SECRET in "x-webhook-secret" header.
  router.post('/api/webhooks/microsoft', (req: Request, res: Response) => {
    const msWebhookCfg = getMicrosoftWebhookConfig();
    if (!msWebhookCfg.secretConfigured) {
      res.status(503).json({
        error: 'MICROSOFT_WEBHOOK_SECRET is not configured yet in Settings > Secrets.',
      });
      return;
    }

    const headerSecret =
      typeof req.headers['x-webhook-secret'] === 'string'
        ? req.headers['x-webhook-secret']
        : undefined;

    if (!verifyWebhookSecret(headerSecret, msWebhookCfg.secret)) {
      res.status(401).json({ error: 'Unauthorized webhook request.' });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Expected a JSON object payload.' });
      return;
    }

    const result = upsertMicrosoftWebhookItem(req.body as MicrosoftWebhookPayload);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    res.status(200).json({
      ok: true,
      source: result.source,
      operation: result.operation,
      id: result.id,
      receivedAtIso: new Date().toISOString(),
    });
  });

  // --- Outbound Power Automate Trigger: Create Microsoft To-Do Task (Aranya -> School) ---
  router.post(
    '/api/integrations/microsoft/webhook/todo',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const msWebhookCfg = getMicrosoftWebhookConfig();
      if (!msWebhookCfg.todoUrl) {
        res.status(400).json({
          error:
            'POWER_AUTOMATE_TODO_WEBHOOK_URL is not configured (or not a valid Microsoft Power Automate HTTPS URL) in Settings > Secrets.',
        });
        return;
      }

      const { title, dueDate, notes } = req.body as {
        title?: string;
        dueDate?: string;
        notes?: string;
      };

      if (!title || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Task title is required.' });
        return;
      }

      // Format dueDate cleanly as ISO timestamp when provided (matching Power Automate schema)
      let formattedDueDate: string | undefined;
      if (dueDate && typeof dueDate === 'string' && dueDate.trim()) {
        const trimmed = dueDate.trim();
        formattedDueDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
          ? `${trimmed}T17:00:00Z`
          : trimmed;
      }

      const outboundPayload: Record<string, string> = {
        secret: msWebhookCfg.secret,
        title: title.trim().slice(0, 240),
      };
      if (formattedDueDate) outboundPayload.dueDate = formattedDueDate;
      if (notes && typeof notes === 'string' && notes.trim()) {
        outboundPayload.notes = notes.trim().slice(0, 1000);
      }

      try {
        const paRes = await fetch(msWebhookCfg.todoUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(outboundPayload),
        });

        if (!paRes.ok) {
          const text = await paRes.text().catch(() => '');
          res.status(502).json({
            error: `Power Automate To-Do flow returned ${paRes.status}${text ? `: ${text.slice(0, 160)}` : ''}`,
          });
          return;
        }

        res.json({ ok: true, pushedAtIso: new Date().toISOString() });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to reach Power Automate To-Do webhook',
        });
      }
    }
  );

  // --- Outbound Power Automate Trigger: Create Outlook Calendar Event (Aranya -> School) ---
  router.post(
    '/api/integrations/microsoft/webhook/calendar',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const msWebhookCfg = getMicrosoftWebhookConfig();
      if (!msWebhookCfg.calendarUrl) {
        res.status(400).json({
          error:
            'POWER_AUTOMATE_CALENDAR_WEBHOOK_URL is not configured (or not a valid Microsoft Power Automate HTTPS URL) in Settings > Secrets.',
        });
        return;
      }

      const { subject, start, end } = req.body as {
        subject?: string;
        start?: string;
        end?: string;
      };

      if (!subject || !start || !end) {
        res.status(400).json({ error: 'Subject, start, and end timestamps are required.' });
        return;
      }

      const outboundPayload = {
        secret: msWebhookCfg.secret,
        subject: subject.trim().slice(0, 240),
        start: start.trim(),
        end: end.trim(),
      };

      try {
        const paRes = await fetch(msWebhookCfg.calendarUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(outboundPayload),
        });

        if (!paRes.ok) {
          const text = await paRes.text().catch(() => '');
          res.status(502).json({
            error: `Power Automate Calendar flow returned ${paRes.status}${text ? `: ${text.slice(0, 160)}` : ''}`,
          });
          return;
        }

        res.json({ ok: true, pushedAtIso: new Date().toISOString() });
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error ? err.message : 'Failed to reach Power Automate Calendar webhook',
        });
      }
    }
  );

  // --- Gmail <-> Power Automate Email Sync Worker: Run Inbound [OUTLOOK-SYNC] Poll ---
  router.post(
    '/api/integrations/microsoft/email-sync/run',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to run the Gmail email sync worker.' });
        return;
      }

      const { forceRescan } = (req.body || {}) as { forceRescan?: boolean };
      const result = await syncOutlookEmailsFromGmail(googleToken, {
        forceRescan: Boolean(forceRescan),
      });
      const feedSnapshot = getMicrosoftWebhookFeed();

      res.json({
        ...result,
        syncedEventCount: feedSnapshot.events.length,
        syncedTaskCount: feedSnapshot.tasks.length,
        processedEmailCount: feedSnapshot.emailWorker.processedEmailCount,
      });
    }
  );

  // --- Gmail <-> Power Automate Outbound Email Sender: [CREATE-TODO] (Aranya -> School) ---
  router.post(
    '/api/integrations/microsoft/email-sync/send-todo',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to send [CREATE-TODO] sync emails.' });
        return;
      }

      const { toEmail, title, dueDate, notes } = req.body as {
        toEmail?: string;
        title?: string;
        dueDate?: string;
        notes?: string;
      };

      if (!title || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Task title is required.' });
        return;
      }

      const targetEmail = validateEmailAddress(toEmail || process.env.SCHOOL_SYNC_EMAIL);
      if (!targetEmail) {
        res.status(400).json({
          error:
            'Enter your school email address in Integrations (or set SCHOOL_SYNC_EMAIL in Secrets) before sending.',
        });
        return;
      }

      let formattedDueDate: string | undefined;
      if (dueDate && typeof dueDate === 'string' && dueDate.trim()) {
        const trimmed = dueDate.trim();
        formattedDueDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
          ? `${trimmed}T17:00:00Z`
          : trimmed;
      }

      const jsonPayload: Record<string, string> = {
        title: title.trim().slice(0, 240),
      };
      if (formattedDueDate) jsonPayload.dueDate = formattedDueDate;
      if (notes && typeof notes === 'string' && notes.trim()) {
        jsonPayload.notes = notes.trim().slice(0, 1000);
      }
      const optionalSecret = process.env.MICROSOFT_WEBHOOK_SECRET?.trim();
      if (optionalSecret) {
        jsonPayload.secret = optionalSecret;
      }

      try {
        const sent = await sendOutlookSyncEmailViaGmail(googleToken.trim(), {
          toEmail: targetEmail,
          subjectTag: OUTBOUND_TODO_SUBJECT_TAG,
          payload: jsonPayload,
        });
        res.json(sent);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to send [CREATE-TODO] email',
        });
      }
    }
  );

  // --- Gmail <-> Power Automate Outbound Email Sender: [CREATE-EVENT] (Aranya -> School) ---
  router.post(
    '/api/integrations/microsoft/email-sync/send-event',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to send [CREATE-EVENT] sync emails.' });
        return;
      }

      const { toEmail, subject, start, end } = req.body as {
        toEmail?: string;
        subject?: string;
        start?: string;
        end?: string;
      };

      if (!subject || !start || !end) {
        res.status(400).json({ error: 'Event subject, start, and end timestamps are required.' });
        return;
      }

      const targetEmail = validateEmailAddress(toEmail || process.env.SCHOOL_SYNC_EMAIL);
      if (!targetEmail) {
        res.status(400).json({
          error:
            'Enter your school email address in Integrations (or set SCHOOL_SYNC_EMAIL in Secrets) before sending.',
        });
        return;
      }

      const jsonPayload: Record<string, string> = {
        subject: subject.trim().slice(0, 240),
        start: start.trim(),
        end: end.trim(),
      };
      const optionalSecret = process.env.MICROSOFT_WEBHOOK_SECRET?.trim();
      if (optionalSecret) {
        jsonPayload.secret = optionalSecret;
      }

      try {
        const sent = await sendOutlookSyncEmailViaGmail(googleToken.trim(), {
          toEmail: targetEmail,
          subjectTag: OUTBOUND_EVENT_SUBJECT_TAG,
          payload: jsonPayload,
        });
        res.json(sent);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to send [CREATE-EVENT] email',
        });
      }
    }
  );

  // --- Confirmed Google Calendar Event Creation ---
  router.post(
    '/api/integrations/google/calendar/events',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to create calendar events.' });
        return;
      }

      const { title, startIso, endIso, description } = req.body as {
        title?: string;
        startIso?: string;
        endIso?: string;
        description?: string;
      };

      if (!title || !startIso || !endIso) {
        res.status(400).json({ error: 'Title, start time, and end time are required.' });
        return;
      }

      try {
        const gRes = await fetch(
          'https://www.googleapis.com/calendar/v3/calendars/primary/events',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${googleToken.trim()}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              summary: title.slice(0, 200),
              description: description?.slice(0, 1000),
              start: { dateTime: startIso },
              end: { dateTime: endIso },
            }),
          }
        );
        if (!gRes.ok) {
          const text = await gRes.text();
          res.status(gRes.status).json({ error: `Google Calendar error: ${text.slice(0, 180)}` });
          return;
        }
        res.json(await gRes.json());
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Calendar sync failed' });
      }
    }
  );

  // --- Confirmed Google Task Status Toggle ---
  router.patch(
    '/api/integrations/google/tasks/:listId/:taskId',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to update Google Tasks.' });
        return;
      }

      const { listId, taskId } = req.params;
      const { status } = req.body as { status?: 'todo' | 'done' };
      if (status !== 'todo' && status !== 'done') {
        res.status(400).json({ error: 'Invalid status' });
        return;
      }

      try {
        const gRes = await fetch(
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
            listId
          )}/tasks/${encodeURIComponent(taskId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${googleToken.trim()}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              status: status === 'done' ? 'completed' : 'needsAction',
              completed: status === 'done' ? new Date().toISOString() : null,
            }),
          }
        );
        if (!gRes.ok) {
          res.status(gRes.status).json({ error: 'Failed to update Google Task' });
          return;
        }
        res.json(await gRes.json());
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Tasks update failed' });
      }
    }
  );

  // --- Confirmed Microsoft To-Do Status Toggle (supports Graph OAuth or Webhook-Synced Store) ---
  router.patch(
    '/api/integrations/microsoft/todo/:listId/:taskId',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const { listId, taskId } = req.params;
      const { status } = req.body as { status?: 'todo' | 'done' };
      if (status !== 'todo' && status !== 'done') {
        res.status(400).json({ error: 'Invalid status' });
        return;
      }

      const session = await getValidMicrosoftToken(req, res);
      if (!session) {
        const updatedLocally = updateLocalWebhookTaskStatus(taskId, status);
        if (updatedLocally) {
          res.json({ ok: true, id: taskId, status, mode: 'webhook-local' });
          return;
        }
        res.status(401).json({ error: 'Microsoft 365 session not active.' });
        return;
      }

      try {
        const mRes = await fetch(
          `https://graph.microsoft.com/v1.0/me/todo/lists/${encodeURIComponent(
            listId
          )}/tasks/${encodeURIComponent(taskId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              status: status === 'done' ? 'completed' : 'notStarted',
            }),
          }
        );
        if (!mRes.ok) {
          res.status(mRes.status).json({ error: 'Failed to update Microsoft To-Do item' });
          return;
        }
        res.json(await mRes.json());
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Microsoft To-Do update failed' });
      }
    }
  );

  // --- Microsoft 365 Popup OAuth Start ---
  router.get(
    '/api/integrations/microsoft/auth-url',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const msCfg = getMicrosoftConfig();
      if (!msCfg.configured) {
        res.status(400).json({
          error:
            'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are not configured yet in Settings > Secrets.',
        });
        return;
      }

      const redirectUri = `${getAppOrigin(req)}/auth/microsoft/callback`;
      const state = crypto.randomBytes(24).toString('base64url');
      res.cookie(MS_STATE_COOKIE, state, {
        ...COOKIE_BASE_OPTIONS,
        maxAge: 10 * 60 * 1000,
      });

      const params = new URLSearchParams({
        client_id: msCfg.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: 'offline_access User.Read Calendars.ReadWrite Tasks.ReadWrite Mail.Read',
        state,
        prompt: 'select_account',
      });

      const authUrl = `https://login.microsoftonline.com/${encodeURIComponent(
        msCfg.tenantId
      )}/oauth2/v2.0/authorize?${params.toString()}`;

      res.json({ url: authUrl, redirectUri });
    }
  );

  // --- Microsoft 365 Popup OAuth Callback (handles with & without trailing slash) ---
  const handleMicrosoftCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const expectedState = req.cookies?.[MS_STATE_COOKIE];

    if (!code || !state || !expectedState || state !== expectedState) {
      res.status(400).send(`
        <html><body style="font-family:sans-serif;padding:24px;background:#F7F4EC;color:#1E221F;">
          <p>Microsoft authorization could not be verified. Please close this window and retry from Aranya.</p>
        </body></html>
      `);
      return;
    }

    const msCfg = getMicrosoftConfig();
    if (!msCfg.configured) {
      res.status(500).send('Microsoft OAuth is not configured on this server.');
      return;
    }

    try {
      const redirectUri = `${getAppOrigin(req)}/auth/microsoft/callback`;
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(msCfg.tenantId)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: msCfg.clientId,
            client_secret: msCfg.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            scope: 'offline_access User.Read Calendars.ReadWrite Tasks.ReadWrite Mail.Read',
          }),
        }
      );

      if (!tokenRes.ok) {
        res.status(400).send(`
          <html><body style="font-family:sans-serif;padding:24px;background:#F7F4EC;color:#1E221F;">
            <p>Token exchange with Microsoft failed. Please verify your redirect URI and client secret.</p>
          </body></html>
        `);
        return;
      }

      const tokenData = (await tokenRes.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };

      const sessionPayload: MicrosoftSessionToken = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
      };

      res.clearCookie(MS_STATE_COOKIE, COOKIE_BASE_OPTIONS);
      res.cookie(MS_COOKIE_NAME, encryptJsonPayload(sessionPayload), {
        ...COOKIE_BASE_OPTIONS,
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      res.send(`
        <!doctype html>
        <html>
          <body style="font-family:sans-serif;padding:32px;background:#F7F4EC;color:#1E221F;">
            <p>Microsoft 365 connected to Aranya. Closing window...</p>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'MICROSOFT_OAUTH_SUCCESS' }, '*');
                window.close();
              }
            </script>
          </body>
        </html>
      `);
    } catch {
      res.status(500).send('Unexpected error connecting Microsoft 365.');
    }
  };

  router.get(['/auth/microsoft/callback', '/auth/microsoft/callback/'], handleMicrosoftCallback);

  router.post(
    '/api/integrations/microsoft/disconnect',
    requireFirebaseAuth,
    (_req: AuthenticatedRequest, res: Response) => {
      res.clearCookie(MS_COOKIE_NAME, COOKIE_BASE_OPTIONS);
      res.json({ disconnected: true });
    }
  );

  // --- ICS Schedule Parser (Canvas / Outlook fallback) ---
  router.post(
    '/api/integrations/ics/parse',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { icsText } = req.body as { icsText?: string };
      if (!icsText || typeof icsText !== 'string') {
        res.status(400).json({ error: 'ICS file content is required.' });
        return;
      }
      const events = parseIcsCalendar(icsText);
      res.json({ events });
    }
  );

  // --- Google Drive Search (name + fullText) ---
  router.get(
    '/api/google/drive/search',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to search Google Drive.' });
        return;
      }

      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
      const escaped = rawQ.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const driveQuery = escaped
        ? `trashed = false and (name contains '${escaped}' or fullText contains '${escaped}')`
        : 'trashed = false';

      try {
        const resp = await fetch(
          `https://www.googleapis.com/drive/v3/files?pageSize=30&orderBy=modifiedTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true&q=${encodeURIComponent(
            driveQuery
          )}&fields=files(id,name,mimeType,webViewLink,modifiedTime)`,
          { headers: { Authorization: `Bearer ${googleToken}` } }
        );
        if (!resp.ok) {
          const text = await resp.text();
          res.status(resp.status).json({ error: `Drive search failed: ${text}` });
          return;
        }
        const data = (await resp.json()) as { files?: DriveFileItem[] };
        const files = (data.files || []).filter((f) => Boolean(f.id && f.name && f.webViewLink));
        res.json({ files });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive search failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Google Drive Folder Contents (list all non-folder files in a folder) ---
  router.get(
    '/api/google/drive/folder/:folderId/files',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Suite to browse Drive folders.' });
        return;
      }

      const { folderId } = req.params;
      if (!folderId || !/^[a-zA-Z0-9_-]+$/.test(folderId)) {
        res.status(400).json({ error: 'Valid folderId is required.' });
        return;
      }

      const q = `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
      try {
        const resp = await fetch(
          `https://www.googleapis.com/drive/v3/files?pageSize=100&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true&q=${encodeURIComponent(
            q
          )}&fields=files(id,name,mimeType,webViewLink,modifiedTime)`,
          { headers: { Authorization: `Bearer ${googleToken}` } }
        );
        if (!resp.ok) {
          const text = await resp.text();
          res.status(resp.status).json({ error: `Drive folder listing failed: ${text}` });
          return;
        }
        const data = (await resp.json()) as { files?: DriveFileItem[] };
        const files = (data.files || []).filter((f) => Boolean(f.id && f.name && f.webViewLink));
        res.json({ files });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive folder listing failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Google Drive Live Sync Bridge for Gemini Notebook / Notes ---
  router.post(
    '/api/google/drive/sync-notebook-doc',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Workspace to sync with Drive / Gemini Notebook.' });
        return;
      }

      const { title, content } = req.body as { title?: string; content?: string };
      if (!title || !content) {
        res.status(400).json({ error: 'title and content are required.' });
        return;
      }

      try {
        // 1. Find or create "Aranya Notebooks" folder
        const folderQuery = encodeURIComponent(
          "name = 'Aranya Notebooks' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
        );
        const searchResp = await fetch(
          `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&fields=files(id,name)`,
          { headers: { Authorization: `Bearer ${googleToken}` } }
        );
        if (!searchResp.ok) {
          const text = await searchResp.text();
          res.status(searchResp.status).json({ error: `Drive folder lookup failed: ${text}` });
          return;
        }
        const searchJson = (await searchResp.json()) as { files?: { id: string; name: string }[] };
        let folderId = searchJson.files?.[0]?.id;

        if (!folderId) {
          const createFolderResp = await fetch('https://www.googleapis.com/drive/v3/files', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${googleToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: 'Aranya Notebooks',
              mimeType: 'application/vnd.google-apps.folder',
            }),
          });
          if (!createFolderResp.ok) {
            const text = await createFolderResp.text();
            res.status(createFolderResp.status).json({ error: `Drive folder creation failed: ${text}` });
            return;
          }
          const createdFolder = (await createFolderResp.json()) as { id: string };
          folderId = createdFolder.id;
        }

        // 2. Check if a doc with the same title already exists in the folder
        const escapedTitle = title.replace(/'/g, "\\'").slice(0, 140);
        const docQuery = encodeURIComponent(
          `name = '${escapedTitle}' and '${folderId}' in parents and trashed = false`
        );
        const docSearchResp = await fetch(
          `https://www.googleapis.com/drive/v3/files?q=${docQuery}&fields=files(id,name,webViewLink)`,
          { headers: { Authorization: `Bearer ${googleToken}` } }
        );
        const docSearchJson = docSearchResp.ok
          ? ((await docSearchResp.json()) as {
              files?: { id: string; name: string; webViewLink?: string }[];
            })
          : { files: [] };
        const existingDoc = docSearchJson.files?.[0];

        if (existingDoc) {
          const updateResp = await fetch(
            `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
              existingDoc.id
            )}?uploadType=media&fields=id,name,webViewLink`,
            {
              method: 'PATCH',
              headers: {
                Authorization: `Bearer ${googleToken}`,
                'Content-Type': 'text/plain; charset=UTF-8',
              },
              body: content,
            }
          );
          if (!updateResp.ok) {
            const text = await updateResp.text();
            res.status(updateResp.status).json({ error: `Drive doc update failed: ${text}` });
            return;
          }
          const updated = (await updateResp.json()) as {
            id: string;
            name: string;
            webViewLink?: string;
          };
          res.json({ synced: true, updated: true, file: updated });
          return;
        }

        // 3. Create new Google Doc via multipart upload
        const boundary = `aranya_boundary_${Date.now()}`;
        const metadata = JSON.stringify({
          name: title.slice(0, 140),
          mimeType: 'application/vnd.google-apps.document',
          parents: [folderId],
        });
        const multipartBody =
          `--${boundary}\r\n` +
          `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${metadata}\r\n` +
          `--${boundary}\r\n` +
          `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
          `${content}\r\n` +
          `--${boundary}--`;

        const uploadResp = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${googleToken}`,
              'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: multipartBody,
          }
        );
        if (!uploadResp.ok) {
          const text = await uploadResp.text();
          res.status(uploadResp.status).json({ error: `Drive doc upload failed: ${text}` });
          return;
        }
        const created = (await uploadResp.json()) as {
          id: string;
          name: string;
          webViewLink?: string;
        };
        res.json({ synced: true, updated: false, file: created });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive sync failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  router.get(
    '/api/google/drive/export-doc/:fileId',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const googleToken = extractGoogleAccessToken(req);
      if (!googleToken) {
        res.status(401).json({ error: 'Reconnect Google Workspace to import from Drive.' });
        return;
      }

      const { fileId } = req.params;
      if (!fileId) {
        res.status(400).json({ error: 'fileId is required.' });
        return;
      }

      try {
        const metaResp = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType`,
          { headers: { Authorization: `Bearer ${googleToken}` } }
        );
        if (!metaResp.ok) {
          const text = await metaResp.text();
          res.status(metaResp.status).json({ error: `Drive file lookup failed: ${text}` });
          return;
        }
        const meta = (await metaResp.json()) as { id: string; name: string; mimeType: string };

        let content = '';
        if (meta.mimeType === 'application/vnd.google-apps.document') {
          let exportResp = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/markdown`,
            { headers: { Authorization: `Bearer ${googleToken}` } }
          );
          if (!exportResp.ok) {
            exportResp = await fetch(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`,
              { headers: { Authorization: `Bearer ${googleToken}` } }
            );
          }
          if (!exportResp.ok) {
            const text = await exportResp.text();
            res.status(exportResp.status).json({ error: `Drive doc export failed: ${text}` });
            return;
          }
          content = await exportResp.text();
        } else {
          const dlResp = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
            { headers: { Authorization: `Bearer ${googleToken}` } }
          );
          if (!dlResp.ok) {
            const text = await dlResp.text();
            res.status(dlResp.status).json({ error: `Drive file download failed: ${text}` });
            return;
          }
          const lower = meta.name.toLowerCase();
          if (meta.mimeType === 'application/pdf' || lower.endsWith('.pdf')) {
            const ab = await dlResp.arrayBuffer();
            const extracted = await extractPdfNoteContent(Buffer.from(ab));
            content = extracted.content;
          } else if (
            meta.mimeType ===
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
            lower.endsWith('.docx')
          ) {
            const ab = await dlResp.arrayBuffer();
            const result = await mammoth.extractRawText({ buffer: Buffer.from(ab) });
            content = result.value || '';
          } else {
            content = await dlResp.text();
          }
        }

        res.json({
          id: meta.id,
          title: meta.name.replace(/\.[^/.]+$/, ''),
          content: content.slice(0, 48000),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive import failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  return router;
}
