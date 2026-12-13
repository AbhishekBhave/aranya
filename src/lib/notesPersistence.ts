import { NOTE_COLLECTIONS, type NoteCollection, type NoteItem } from '../types/aranya';

export type FolioMode = 'write' | 'split' | 'read';

export interface NotesViewPreferences {
  selectedNoteId: string | null;
  collectionFilter: NoteCollection | 'All';
  courseFilterId: string;
  perNoteMode: Record<string, FolioMode>;
}

const NOTES_PREFS_PREFIX = 'aranya_notes_prefs_v1:';
const MAX_SAVED_NOTE_MODES = 200;

function isValidFolioMode(val: unknown): val is FolioMode {
  return val === 'write' || val === 'split' || val === 'read';
}

function isValidCollectionFilter(val: unknown): val is NoteCollection | 'All' {
  return val === 'All' || (typeof val === 'string' && NOTE_COLLECTIONS.includes(val as NoteCollection));
}

/**
 * Resolves which FolioMode a note should render in across page refreshes and devices:
 * - Honors an explicit per-note mode chosen by the user ('read', 'split', or 'write')
 * - Otherwise defaults notes with content (imported PDFs, Drive docs, formatted lecture notes)
 *   to 'read' so Markdown & KaTeX formatting renders immediately instead of reverting to raw source
 * - Defaults empty new notes to 'write' so the editor is ready for typing
 */
export function resolveNoteFolioMode(
  note: Pick<NoteItem, 'id' | 'content'> | null | undefined,
  perNoteMode: Record<string, FolioMode> = {}
): FolioMode {
  if (!note) return 'write';
  const saved = perNoteMode[note.id];
  if (isValidFolioMode(saved)) {
    return saved;
  }
  return note.content && note.content.trim().length > 0 ? 'read' : 'write';
}

export function extractTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object') {
    const maybeMillis = ts as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof maybeMillis.toMillis === 'function') {
      return maybeMillis.toMillis();
    }
    if (typeof maybeMillis.seconds === 'number') {
      return maybeMillis.seconds * 1000 + Math.floor((maybeMillis.nanoseconds || 0) / 1_000_000);
    }
  }
  return 0;
}

/**
 * Orders notes deterministically with most recently updated/imported notes first,
 * preventing Firestore document-ID ordering from scrambling the active note on refresh.
 */
export function sortNotesByRecency(notes: NoteItem[]): NoteItem[] {
  return [...notes].sort((a, b) => {
    const aMs = extractTimestampMs(a.updatedAt) || extractTimestampMs(a.createdAt);
    const bMs = extractTimestampMs(b.updatedAt) || extractTimestampMs(b.createdAt);
    if (bMs !== aMs) return bMs - aMs;
    return a.title.localeCompare(b.title);
  });
}

export function loadNotesViewPrefs(uid?: string): NotesViewPreferences {
  const fallback: NotesViewPreferences = {
    selectedNoteId: null,
    collectionFilter: 'All',
    courseFilterId: '',
    perNoteMode: {},
  };
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(`${NOTES_PREFS_PREFIX}${uid || 'default'}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<NotesViewPreferences>;

    const cleanModes: Record<string, FolioMode> = {};
    if (parsed.perNoteMode && typeof parsed.perNoteMode === 'object') {
      for (const [k, v] of Object.entries(parsed.perNoteMode).slice(-MAX_SAVED_NOTE_MODES)) {
        if (isValidFolioMode(v)) {
          cleanModes[k] = v;
        }
      }
    }

    return {
      selectedNoteId: typeof parsed.selectedNoteId === 'string' ? parsed.selectedNoteId : null,
      collectionFilter: isValidCollectionFilter(parsed.collectionFilter)
        ? parsed.collectionFilter
        : 'All',
      courseFilterId: typeof parsed.courseFilterId === 'string' ? parsed.courseFilterId : '',
      perNoteMode: cleanModes,
    };
  } catch {
    return fallback;
  }
}

export function saveNotesViewPrefs(uid: string | undefined, prefs: NotesViewPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(prefs.perNoteMode).slice(-MAX_SAVED_NOTE_MODES);
    const trimmed: NotesViewPreferences = {
      selectedNoteId: prefs.selectedNoteId,
      collectionFilter: prefs.collectionFilter,
      courseFilterId: prefs.courseFilterId,
      perNoteMode: Object.fromEntries(entries),
    };
    window.localStorage.setItem(
      `${NOTES_PREFS_PREFIX}${uid || 'default'}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // Ignore storage quota / private browsing errors
  }
}
