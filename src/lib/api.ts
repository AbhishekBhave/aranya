import { useQuery } from '@tanstack/react-query';
import { auth, getGoogleAccessToken } from './firebase';
import type {
  DriveFileItem,
  EmailSyncRunResponse,
  FlashcardItem,
  ImageGenerationMode,
  IntegrationsFeedResponse,
  ProposedWorkspaceAction,
  WorkspaceKnowledgeDigest,
} from '../types/aranya';

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (user) {
    const idToken = await user.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }
  const googleToken = getGoogleAccessToken();
  if (googleToken) {
    headers['X-Aranya-Google-Token'] = googleToken;
  }
  return headers;
}

export async function fetchIntegrationsFeed(): Promise<IntegrationsFeedResponse> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/feed', {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to sync integrations' }));
    throw new Error(err.error || 'Failed to sync integrations');
  }
  return res.json() as Promise<IntegrationsFeedResponse>;
}

export function useIntegrationsFeed(enabled: boolean, googleTokenKey: string | null) {
  return useQuery({
    // Use the actual token value (not just Boolean) so the query refetches
    // when the user reconnects and gets a fresh access token. This ensures
    // switching from null→token or oldToken→newToken triggers a new fetch.
    queryKey: ['integrations-feed', googleTokenKey ?? false],
    queryFn: fetchIntegrationsFeed,
    enabled,
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

export async function getMicrosoftAuthUrl(): Promise<{ url: string; redirectUri: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/auth-url', {
    headers,
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not initialize Microsoft 365 login');
  return data;
}

export async function disconnectMicrosoft(): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/disconnect', {
    method: 'POST',
    headers,
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to disconnect Microsoft 365');
}

export async function createGoogleCalendarEvent(payload: {
  title: string;
  startIso: string;
  endIso: string;
  description?: string;
}): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/google/calendar/events', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Calendar event creation failed' }));
    throw new Error(err.error || 'Calendar event creation failed');
  }
}

export async function updateGoogleTaskStatus(
  listId: string,
  taskId: string,
  status: 'todo' | 'done'
): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch(
    `/api/integrations/google/tasks/${encodeURIComponent(listId)}/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status }),
      credentials: 'include',
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Google Task update failed' }));
    throw new Error(err.error || 'Google Task update failed');
  }
}

export async function updateMicrosoftTodoStatus(
  listId: string,
  taskId: string,
  status: 'todo' | 'done'
): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch(
    `/api/integrations/microsoft/todo/${encodeURIComponent(listId)}/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status }),
      credentials: 'include',
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Microsoft To-Do update failed' }));
    throw new Error(err.error || 'Microsoft To-Do update failed');
  }
}

export async function pushTaskToMicrosoftTodoWebhook(payload: {
  title: string;
  dueDate?: string;
  notes?: string;
}): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/webhook/todo', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to push task to Microsoft To-Do' }));
    throw new Error(err.error || 'Failed to push task to Microsoft To-Do');
  }
}

export async function pushEventToOutlookCalendarWebhook(payload: {
  subject: string;
  start: string;
  end: string;
}): Promise<void> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/webhook/calendar', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to push event to Outlook Calendar' }));
    throw new Error(err.error || 'Failed to push event to Outlook Calendar');
  }
}

export async function runMicrosoftEmailSync(
  options?: { forceRescan?: boolean }
): Promise<EmailSyncRunResponse> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/email-sync/run', {
    method: 'POST',
    headers,
    body: JSON.stringify({ forceRescan: Boolean(options?.forceRescan) }),
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({ error: 'Failed to run email sync worker' }));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to run email sync worker');
  }
  return data as EmailSyncRunResponse;
}

export async function sendTodoEmailToSchool(payload: {
  toEmail?: string;
  title: string;
  dueDate?: string;
  notes?: string;
}): Promise<{ ok: true; messageId: string; toEmail: string; subjectTag: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/email-sync/send-todo', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({ error: 'Failed to send [CREATE-TODO] email' }));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to send [CREATE-TODO] email');
  }
  return data;
}

export async function sendEventEmailToSchool(payload: {
  toEmail?: string;
  subject: string;
  start: string;
  end: string;
}): Promise<{ ok: true; messageId: string; toEmail: string; subjectTag: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/microsoft/email-sync/send-event', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({ error: 'Failed to send [CREATE-EVENT] email' }));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to send [CREATE-EVENT] email');
  }
  return data;
}

export async function parseIcsTextOnServer(icsText: string): Promise<{
  events: {
    title: string;
    source: 'canvas-ics' | 'outlook-ics' | 'ics';
    startIso: string;
    endIso: string;
    location?: string;
    description?: string;
  }[];
}> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/integrations/ics/parse', {
    method: 'POST',
    headers,
    body: JSON.stringify({ icsText }),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not parse ICS calendar file');
  return data;
}

// --- Server-Side Gemini Streaming SSE Helpers ---
async function consumeSseStream(
  url: string,
  body: Record<string, unknown>,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
  onStatus?: (status: string) => void,
  onProposedActions?: (actions: ProposedWorkspaceAction[]) => void
): Promise<string> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'include',
    signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gemini request failed' }));
    throw new Error(err.error || 'Gemini request failed');
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming not supported in this browser');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payloadStr = trimmed.slice(5).trim();
      if (!payloadStr) continue;
      const parsed = JSON.parse(payloadStr) as {
        chunk?: string;
        status?: string;
        proposedActions?: ProposedWorkspaceAction[];
        done?: boolean;
        error?: string;
      };
      if (parsed.error) throw new Error(parsed.error);
      if (parsed.status) {
        onStatus?.(parsed.status);
      }
      if (Array.isArray(parsed.proposedActions) && parsed.proposedActions.length > 0) {
        onProposedActions?.(parsed.proposedActions);
      }
      if (parsed.chunk) {
        fullText += parsed.chunk;
        onChunk(fullText);
      }
    }
  }

  return fullText;
}

export function streamGeminiChat(
  params: {
    history: { role: 'user' | 'assistant'; content: string }[];
    message: string;
    workspaceContext?: string;
    workspaceDigest?: WorkspaceKnowledgeDigest;
    imageMode?: ImageGenerationMode;
  },
  onChunk: (accumulatedText: string) => void,
  signal?: AbortSignal,
  onStatus?: (status: string) => void,
  onProposedActions?: (actions: ProposedWorkspaceAction[]) => void
): Promise<string> {
  return consumeSseStream('/api/gemini/chat', params, onChunk, signal, onStatus, onProposedActions);
}

export function streamNotebookQuery(
  params: {
    notebookTitle: string;
    sources: { title: string; kind: string; content: string }[];
    history: { role: 'user' | 'assistant'; content: string }[];
    question: string;
    imageMode?: ImageGenerationMode;
  },
  onChunk: (accumulatedText: string) => void,
  signal?: AbortSignal,
  onStatus?: (status: string) => void
): Promise<string> {
  return consumeSseStream('/api/gemini/notebook/query', params, onChunk, signal, onStatus);
}

export async function generateNotebookStudioArtifact(params: {
  notebookTitle: string;
  kind: 'study-guide' | 'briefing-outline' | 'flashcards' | 'visual-diagram';
  sources: { title: string; kind: string; content: string }[];
}): Promise<{
  kind: 'study-guide' | 'briefing-outline' | 'flashcards' | 'visual-diagram';
  title: string;
  content?: string;
  flashcards?: FlashcardItem[];
}> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/gemini/notebook/studio', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not generate studio synthesis');
  return data;
}

export async function extractNoteFromFile(params: {
  filename: string;
  mimeType: string;
  base64Data: string;
}): Promise<{ title: string; content: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/notes/extract', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not extract note from file');
  return data as { title: string; content: string };
}

export async function syncNotebookDocToDrive(params: {
  title: string;
  content: string;
}): Promise<{
  synced: boolean;
  updated: boolean;
  file: { id: string; name: string; webViewLink?: string };
}> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/google/drive/sync-notebook-doc', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not sync doc to Google Drive');
  return data;
}

async function parseJsonSafe<T>(res: Response, fallbackError: string): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text().catch(() => '');
    if (text.trimStart().startsWith('<')) {
      throw new Error(
        `${fallbackError} (Server returned HTML instead of JSON — restart "npm run dev" so the new backend route is loaded.)`
      );
    }
    throw new Error(fallbackError);
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

export async function formatNoteEquations(content: string): Promise<{ content: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/notes/format-equations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ content }),
    credentials: 'include',
  });
  return parseJsonSafe<{ content: string }>(res, 'Could not format equations in note');
}

export async function searchDriveFiles(query: string): Promise<DriveFileItem[]> {
  const headers = await buildAuthHeaders();
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const res = await fetch(`/api/google/drive/search?${params.toString()}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  const data = await parseJsonSafe<{ files?: DriveFileItem[] }>(res, 'Could not search Google Drive');
  return data.files || [];
}

export async function listDriveFolderFiles(folderId: string): Promise<DriveFileItem[]> {
  const headers = await buildAuthHeaders();
  const res = await fetch(`/api/google/drive/folder/${encodeURIComponent(folderId)}/files`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  const data = await parseJsonSafe<{ files?: DriveFileItem[] }>(res, 'Could not list Drive folder');
  return data.files || [];
}

export async function exportDriveDocContent(
  fileId: string
): Promise<{ id: string; title: string; content: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch(`/api/google/drive/export-doc/${encodeURIComponent(fileId)}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  return parseJsonSafe<{ id: string; title: string; content: string }>(
    res,
    'Could not import doc from Google Drive'
  );
}

// --- Active Recall Study Session API Helpers ---
export interface StudyFlashcardDto {
  front: string;
  back: string;
  topic: string;
  sourceRef?: string;
}

export interface StudyExamQuestionDto {
  kind: 'mcq' | 'short-answer';
  topic: string;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  modelAnswer: string;
  sourceRef?: string;
}

export async function generateStudySessionMaterial(params: {
  mode: 'flashcards' | 'exam';
  sources: { title: string; content: string }[];
  count?: number;
}): Promise<{ cards?: StudyFlashcardDto[]; questions?: StudyExamQuestionDto[] }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/notes/study/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    credentials: 'include',
  });
  return parseJsonSafe<{ cards?: StudyFlashcardDto[]; questions?: StudyExamQuestionDto[] }>(
    res,
    'Could not generate active recall study material'
  );
}

export interface BlurtEvaluationDto {
  scorePct: number;
  recalledWell: string[];
  missedConcepts: { concept: string; detail: string }[];
  misconceptions: string[];
}

export interface FeynmanEvaluationDto {
  clarityScore: number;
  whatLanded: string[];
  stumblesOrJargon: string[];
  followUpQuestion: string;
  simplerFraming: string;
}

export interface ConceptMapEvaluationDto {
  completenessPct: number;
  accurateLinks: string[];
  missingNodes: string[];
  missingConnections: { from: string; to: string; relation: string }[];
}

export interface ExamShortAnswerGradeDto {
  id: string;
  scorePct: number;
  feedback: string;
}

export async function evaluateStudyAttempt<T>(params: {
  mode: 'blurt' | 'feynman' | 'concept-map' | 'exam-grade';
  sources: { title: string; content: string }[];
  payload: Record<string, unknown>;
}): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/notes/study/evaluate', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    credentials: 'include',
  });
  return parseJsonSafe<T>(res, 'Could not evaluate active recall attempt');
}

export async function generateWeeklyJournalSynthesis(payload: {
  weekStartKey: string;
  reflections: Array<{ dateKey: string; eveningReflection?: string; gratitude?: string }>;
  completedTasks: string[];
  focusMinutes: number;
  pillarBreakdown?: Record<string, number>;
}): Promise<{ synthesis: string }> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/gemini/journal/weekly-synthesis', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    credentials: 'include',
  });
  return parseJsonSafe<{ synthesis: string }>(
    res,
    'Could not generate weekly journal synthesis'
  );
}
