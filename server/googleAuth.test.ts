import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import express from 'express';
import { createIntegrationsRouter, extractGoogleAccessToken, fetchGoogleFeed } from './integrations.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('fetchGoogleFeed', () => {
  it('returns normalized Calendar, Tasks, Gmail, and Drive items on 200 responses', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.startsWith('https://www.googleapis.com/calendar/v3/')) {
        return jsonResponse({
          items: [
            {
              id: 'ev-1',
              summary: 'Deep Work',
              start: { dateTime: '2026-12-01T10:00:00Z' },
              end: { dateTime: '2026-12-01T11:30:00Z' },
            },
          ],
        });
      }
      if (url === 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=6') {
        return jsonResponse({ items: [{ id: 'list-1', title: 'My Tasks' }] });
      }
      if (url.startsWith('https://tasks.googleapis.com/tasks/v1/lists/list-1/tasks')) {
        return jsonResponse({
          items: [{ id: 'task-1', title: 'Finish lab', status: 'needsAction' }],
        });
      }
      if (url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?')) {
        return jsonResponse({ messages: [{ id: 'msg-1' }] });
      }
      if (url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages/msg-1')) {
        return jsonResponse({
          id: 'msg-1',
          snippet: 'Important update',
          internalDate: String(Date.UTC(2026, 11, 1, 9, 0, 0)),
          payload: {
            headers: [
              { name: 'Subject', value: 'Syllabus Update' },
              { name: 'From', value: 'Professor <prof@example.edu>' },
            ],
          },
        });
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
        return jsonResponse({
          files: [
            {
              id: 'file-1',
              name: 'Study Notes',
              mimeType: 'application/vnd.google-apps.document',
              webViewLink: 'https://docs.google.com/document/d/file-1/edit',
            },
          ],
        });
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const result = await fetchGoogleFeed('valid-token-12345');
    assert.equal(result.allFailed, false);
    assert.equal(result.expired, false);
    assert.equal(result.error, undefined);
    assert.equal(result.events.length, 1);
    assert.equal(result.events[0].title, 'Deep Work');
    assert.equal(result.tasks.length, 1);
    assert.equal(result.tasks[0].title, 'Finish lab');
    assert.equal(result.triage.length, 1);
    assert.equal(result.triage[0].title, 'Syllabus Update');
    assert.equal(result.driveFiles.length, 1);
    assert.equal(result.driveFiles[0].name, 'Study Notes');
  });

  it('marks session expired when all 4 Google APIs return 401', async () => {
    globalThis.fetch = (async () => {
      return jsonResponse({ error: { message: 'Invalid Credentials' } }, 401);
    }) as typeof fetch;

    const result = await fetchGoogleFeed('expired-token-12345');
    assert.equal(result.allFailed, true);
    assert.equal(result.expired, true);
    assert.match(result.error || '', /expired/i);
  });

  it('marks session expired when all 4 fail and at least one is 401', async () => {
    let call = 0;
    globalThis.fetch = (async () => {
      call += 1;
      if (call === 4) {
        return jsonResponse({ error: { message: 'Backend Error' } }, 500);
      }
      return jsonResponse({ error: { message: 'Invalid Credentials' } }, 401);
    }) as typeof fetch;

    const result = await fetchGoogleFeed('expired-token-mixed');
    assert.equal(result.allFailed, true);
    assert.equal(result.expired, true);
    assert.match(result.error || '', /expired/i);
  });

  it('reports partial sync error when 1 service returns 403 and others succeed', async () => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://www.googleapis.com/calendar/v3/')) {
        return jsonResponse({ error: { message: 'Insufficient Permission' } }, 403);
      }
      if (url.startsWith('https://tasks.googleapis.com/')) {
        return jsonResponse({ items: [] });
      }
      if (url.startsWith('https://gmail.googleapis.com/')) {
        return jsonResponse({ messages: [] });
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/')) {
        return jsonResponse({ files: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const result = await fetchGoogleFeed('partial-scope-token');
    assert.equal(result.allFailed, false);
    assert.equal(result.expired, false);
    assert.match(result.error || '', /^Partial Google sync/);
  });

  it('reports API access failure when all 4 services return 403', async () => {
    globalThis.fetch = (async () => {
      return jsonResponse({ error: { message: 'Insufficient Permission' } }, 403);
    }) as typeof fetch;

    const result = await fetchGoogleFeed('forbidden-token-12345');
    assert.equal(result.allFailed, true);
    assert.equal(result.expired, false);
    assert.match(result.error || '', /^Google API access failed:/);
  });
});

describe('integrations router auth guards', () => {
  async function withTestServer(fn: (baseUrl: string) => Promise<void>) {
    const app = express();
    app.use(express.json());
    app.use(createIntegrationsRouter());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to bind test server');
    }
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    try {
      await fn(baseUrl);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('rejects /api/integrations/feed without Bearer token with 401', async () => {
    await withTestServer(async (baseUrl) => {
      const res = await originalFetch(`${baseUrl}/api/integrations/feed`);
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error?: string };
      assert.equal(body.error, 'Authentication required');
    });
  });

  it('rejects /api/integrations/feed with malformed Bearer token with 401', async () => {
    await withTestServer(async (baseUrl) => {
      const res = await originalFetch(`${baseUrl}/api/integrations/feed`, {
        headers: { Authorization: 'Bearer not-a-valid-firebase-jwt' },
      });
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error?: string };
      assert.equal(body.error, 'Invalid or expired session token');
    });
  });
});

describe('extractGoogleAccessToken', () => {
  it('reads X-Aranya-Google-Token when X-Google-Access-Token is stripped', () => {
    const req = {
      headers: { 'x-aranya-google-token': '  ya29.valid-aranya-token  ' },
    } as unknown as Parameters<typeof extractGoogleAccessToken>[0];
    assert.equal(extractGoogleAccessToken(req), 'ya29.valid-aranya-token');
  });

  it('falls back to X-Google-Access-Token if X-Aranya-Google-Token is absent', () => {
    const req = {
      headers: { 'x-google-access-token': 'ya29.legacy-token' },
    } as unknown as Parameters<typeof extractGoogleAccessToken>[0];
    assert.equal(extractGoogleAccessToken(req), 'ya29.legacy-token');
  });

  it('returns null when neither header is present or token is too short', () => {
    const emptyReq = { headers: {} } as unknown as Parameters<typeof extractGoogleAccessToken>[0];
    const shortReq = {
      headers: { 'x-aranya-google-token': 'short' },
    } as unknown as Parameters<typeof extractGoogleAccessToken>[0];
    assert.equal(extractGoogleAccessToken(emptyReq), null);
    assert.equal(extractGoogleAccessToken(shortReq), null);
  });
});
