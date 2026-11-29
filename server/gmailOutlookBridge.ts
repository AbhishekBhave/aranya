import {
  getEmailWorkerStats,
  hasProcessedEmailId,
  markProcessedEmailIds,
  recordEmailWorkerRun,
  upsertMicrosoftWebhookItem,
  type MicrosoftWebhookPayload,
} from './microsoftWebhooks.ts';

export const INBOUND_SYNC_SUBJECT_TAG = '[OUTLOOK-SYNC]';
export const OUTBOUND_TODO_SUBJECT_TAG = '[CREATE-TODO]';
export const OUTBOUND_EVENT_SUBJECT_TAG = '[CREATE-EVENT]';

const MAX_BODY_BYTES = 128_000;
const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export interface EmailSyncRunResult {
  checkedAtIso: string;
  newMessagesFound: number;
  upsertedCount: number;
  deletedCount: number;
  skippedCount: number;
  parseErrors: string[];
  throttled?: boolean;
  error?: string;
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailMessagePart[];
}

interface GmailFullMessage {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: GmailMessagePart & {
    headers?: { name: string; value: string }[];
  };
}

let inFlightSync: Promise<EmailSyncRunResult> | null = null;
let lastCompletedRunMs = 0;

/**
 * Strictly validates an email address and prevents RFC 2822 header injection.
 */
export function validateEmailAddress(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  if (/[\r\n\0,;<>]/.test(trimmed)) return null;
  if (!EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

function decodeBase64UrlUtf8(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(normalized, 'base64');
  if (buf.length > MAX_BODY_BYTES) {
    return buf.subarray(0, MAX_BODY_BYTES).toString('utf-8');
  }
  return buf.toString('utf-8');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : '';
    });
}

function htmlToPlainText(html: string): string {
  const withoutBlocks = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withoutBlocks);
}

function collectMimeBodies(
  part: GmailMessagePart | undefined,
  plainParts: string[],
  htmlParts: string[]
): void {
  if (!part) return;
  const mime = (part.mimeType || '').toLowerCase();
  if (part.body?.data) {
    const decoded = decodeBase64UrlUtf8(part.body.data);
    if (mime.startsWith('text/plain')) {
      plainParts.push(decoded);
    } else if (mime.startsWith('text/html')) {
      htmlParts.push(decoded);
    } else if (!part.parts || part.parts.length === 0) {
      plainParts.push(decoded);
    }
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      collectMimeBodies(child, plainParts, htmlParts);
    }
  }
}

function tryParseJsonObject(rawText: string): MicrosoftWebhookPayload | null {
  // Normalize smart quotes and zero-width chars that Outlook rich-text editors sometimes insert
  const cleaned = rawText
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();

  if (!cleaned) return null;

  const candidates: string[] = [cleaned];

  // Extract fenced ```json ... ``` block if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  // Extract outermost { ... } JSON object
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as MicrosoftWebhookPayload;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function extractPayloadFromGmailMessage(
  msg: GmailFullMessage
): MicrosoftWebhookPayload | null {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];
  collectMimeBodies(msg.payload, plainParts, htmlParts);

  for (const text of plainParts) {
    const parsed = tryParseJsonObject(text);
    if (parsed) return parsed;
  }

  for (const html of htmlParts) {
    const parsed = tryParseJsonObject(htmlToPlainText(html));
    if (parsed) return parsed;
  }

  if (msg.snippet) {
    return tryParseJsonObject(decodeHtmlEntities(msg.snippet));
  }

  return null;
}

async function runGmailSyncInternal(
  googleAccessToken: string,
  forceRescan: boolean
): Promise<EmailSyncRunResult> {
  const checkedAtIso = new Date().toISOString();
  const headers = { Authorization: `Bearer ${googleAccessToken}` };
  const query = `subject:"${INBOUND_SYNC_SUBJECT_TAG}" -in:trash -in:spam`;

  try {
    const listRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(
        query
      )}&maxResults=30`,
      { headers }
    );

    if (!listRes.ok) {
      const errorMsg =
        listRes.status === 401 || listRes.status === 403
          ? 'Google Gmail session expired or lacks read permission — click Refresh Google Token.'
          : `Gmail sync query returned ${listRes.status}.`;
      recordEmailWorkerRun({ checkedAtIso, upserted: 0, deleted: 0, error: errorMsg });
      return {
        checkedAtIso,
        newMessagesFound: 0,
        upsertedCount: 0,
        deletedCount: 0,
        skippedCount: 0,
        parseErrors: [],
        error: errorMsg,
      };
    }

    const listData = (await listRes.json()) as { messages?: { id: string }[] };
    const rawIds = (listData.messages || []).map((m) => m.id);
    const pendingIds = forceRescan
      ? rawIds
      : rawIds.filter((id) => !hasProcessedEmailId(id));

    if (pendingIds.length === 0) {
      recordEmailWorkerRun({ checkedAtIso, upserted: 0, deleted: 0 });
      lastCompletedRunMs = Date.now();
      return {
        checkedAtIso,
        newMessagesFound: 0,
        upsertedCount: 0,
        deletedCount: 0,
        skippedCount: rawIds.length,
        parseErrors: [],
      };
    }

    // Fetch full messages in bounded batches of 5
    const fetchedMessages: GmailFullMessage[] = [];
    for (let i = 0; i < pendingIds.length; i += 5) {
      const batch = pendingIds.slice(i, i + 5);
      const settled = await Promise.allSettled(
        batch.map(async (id) => {
          const r = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
              id
            )}?format=full`,
            { headers }
          );
          if (!r.ok) return null;
          return (await r.json()) as GmailFullMessage;
        })
      );
      for (const item of settled) {
        if (item.status === 'fulfilled' && item.value) {
          fetchedMessages.push(item.value);
        }
      }
    }

    // Sort oldest -> newest so create/update/delete apply in true chronological sequence
    fetchedMessages.sort(
      (a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0)
    );

    let upsertedCount = 0;
    let deletedCount = 0;
    let skippedCount = rawIds.length - pendingIds.length;
    const parseErrors: string[] = [];
    const succeededIds: string[] = [];

    for (const msg of fetchedMessages) {
      const subjectHeader =
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === 'subject')?.value || '';

      // Double-check subject tag matches inbound sync tag (never re-ingest outbound [CREATE-*] tags)
      if (!subjectHeader.toUpperCase().includes(INBOUND_SYNC_SUBJECT_TAG)) {
        skippedCount++;
        continue;
      }

      const payload = extractPayloadFromGmailMessage(msg);
      if (!payload) {
        parseErrors.push(`Message ${msg.id.slice(0, 8)} had no parseable JSON object.`);
        continue;
      }

      const res = upsertMicrosoftWebhookItem(payload);
      if (!res.ok) {
        parseErrors.push(`Message ${msg.id.slice(0, 8)}: ${res.error}`);
        continue;
      }

      succeededIds.push(msg.id);
      if (res.operation === 'deleted') {
        deletedCount++;
      } else {
        upsertedCount++;
      }
    }

    if (succeededIds.length > 0) {
      markProcessedEmailIds(succeededIds);
    }

    const summaryErr =
      parseErrors.length > 0 ? parseErrors[0] : undefined;

    recordEmailWorkerRun({
      checkedAtIso,
      upserted: upsertedCount,
      deleted: deletedCount,
      error: summaryErr,
    });
    lastCompletedRunMs = Date.now();

    return {
      checkedAtIso,
      newMessagesFound: pendingIds.length,
      upsertedCount,
      deletedCount,
      skippedCount,
      parseErrors: parseErrors.slice(0, 5),
      error: summaryErr,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Unexpected Gmail email sync error.';
    recordEmailWorkerRun({ checkedAtIso, upserted: 0, deleted: 0, error: errorMsg });
    return {
      checkedAtIso,
      newMessagesFound: 0,
      upsertedCount: 0,
      deletedCount: 0,
      skippedCount: 0,
      parseErrors: [],
      error: errorMsg,
    };
  }
}

/**
 * Runs the Gmail [OUTLOOK-SYNC] email sync worker with concurrency coalescing and optional cooldown.
 */
export async function syncOutlookEmailsFromGmail(
  googleAccessToken: string,
  options?: { minIntervalMs?: number; forceRescan?: boolean }
): Promise<EmailSyncRunResult> {
  const minIntervalMs = options?.minIntervalMs ?? 0;
  const forceRescan = Boolean(options?.forceRescan);

  if (inFlightSync) {
    return inFlightSync;
  }

  if (!forceRescan && minIntervalMs > 0 && Date.now() - lastCompletedRunMs < minIntervalMs) {
    const stats = getEmailWorkerStats();
    return {
      checkedAtIso: stats.lastCheckedIso || new Date().toISOString(),
      newMessagesFound: 0,
      upsertedCount: 0,
      deletedCount: 0,
      skippedCount: 0,
      parseErrors: [],
      throttled: true,
    };
  }

  inFlightSync = runGmailSyncInternal(googleAccessToken, forceRescan).finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}

/**
 * Sends a clean plain-text JSON sync email via the user's connected Gmail account
 * to trigger their Power Automate "When a new email arrives (V3)" school flow.
 */
export async function sendOutlookSyncEmailViaGmail(
  googleAccessToken: string,
  params: {
    toEmail: string;
    subjectTag: typeof OUTBOUND_TODO_SUBJECT_TAG | typeof OUTBOUND_EVENT_SUBJECT_TAG;
    payload: Record<string, unknown>;
  }
): Promise<{
  ok: true;
  messageId: string;
  toEmail: string;
  subjectTag: string;
  sentAtIso: string;
}> {
  const validTo = validateEmailAddress(params.toEmail);
  if (!validTo) {
    throw new Error('Please configure a valid school email address before sending sync emails.');
  }

  if (
    params.subjectTag !== OUTBOUND_TODO_SUBJECT_TAG &&
    params.subjectTag !== OUTBOUND_EVENT_SUBJECT_TAG
  ) {
    throw new Error('Invalid sync subject tag.');
  }

  const jsonBody = JSON.stringify(params.payload, null, 2);
  const rawMime = [
    `To: ${validTo}`,
    `Subject: ${params.subjectTag}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    jsonBody,
  ].join('\r\n');

  const rawBase64Url = Buffer.from(rawMime, 'utf-8').toString('base64url');

  const sendRes = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${googleAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: rawBase64Url }),
    }
  );

  if (!sendRes.ok) {
    if (sendRes.status === 403 || sendRes.status === 401) {
      throw new Error(
        'Gmail send permission is not active yet. Click "Refresh Google Token" in Integrations to grant Gmail send access.'
      );
    }
    const errText = await sendRes.text().catch(() => '');
    throw new Error(
      `Gmail send failed (${sendRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`
    );
  }

  const sentData = (await sendRes.json()) as { id?: string };
  return {
    ok: true,
    messageId: sentData.id || 'sent',
    toEmail: validTo,
    subjectTag: params.subjectTag,
    sentAtIso: new Date().toISOString(),
  };
}
