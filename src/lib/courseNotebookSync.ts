import {
  LIMITS,
  type CourseItem,
  type NoteItem,
  type NotebookSource,
} from '../types/aranya';
import { sortNotesByRecency } from './notesPersistence';

function defaultMakeSourceId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `src_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function formatCourseLabel(course: Pick<CourseItem, 'code' | 'title'>): string {
  return course.code ? `${course.code} · ${course.title}` : course.title;
}

export function buildCourseSyllabusSource(
  course: CourseItem,
  existingId?: string,
  enabled = true,
  createId: () => string = defaultMakeSourceId
): NotebookSource {
  const modulesBody =
    course.modules.length > 0
      ? course.modules.map((m) => `- [${m.completed ? 'x' : ' '}] ${m.title}`).join('\n')
      : 'No modules yet.';
  const lines = [
    `Course: ${formatCourseLabel(course)}`,
    course.instructor ? `Instructor: ${course.instructor}` : '',
    `Modules:\n${modulesBody}`,
  ].filter(Boolean);

  return {
    id: existingId || createId(),
    kind: 'course',
    refId: course.id,
    title: `${formatCourseLabel(course)} Syllabus`,
    content: lines.join('\n'),
    enabled,
  };
}

export function buildCourseNoteSource(
  note: Pick<NoteItem, 'id' | 'title' | 'content'>,
  existingId?: string,
  enabled = true,
  createId: () => string = defaultMakeSourceId
): NotebookSource {
  return {
    id: existingId || createId(),
    kind: 'note',
    refId: note.id,
    title: note.title.trim() || 'Untitled Note',
    content: note.content || '(Empty note)',
    enabled,
  };
}

export function areNotebookSourcesEqual(a: NotebookSource[], b: NotebookSource[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (
      left.id !== right.id ||
      left.kind !== right.kind ||
      (left.refId || '') !== (right.refId || '') ||
      left.title !== right.title ||
      left.content !== right.content ||
      left.enabled !== right.enabled
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Reconciles a Course Notebook's `sources` array against live workspace state:
 * 1. Ensures the course syllabus source is present and reflects current modules (preserving its `enabled` toggle).
 * 2. Automatically inserts every note denoted to `course.id` (`note.linkedCourseId === course.id`) with `enabled: true`.
 * 3. Keeps existing course-note sources live-synced when note titles/contents are edited or math-formatted,
 *    while preserving user `enabled` mute/solo toggles.
 * 4. Removes stale `note` sources if the note was deleted or unlinked/reassigned away from `course.id`.
 * 5. Preserves custom readings, Drive imports, and life-lesson sources untouched.
 */
export function reconcileCourseNotebookSources(params: {
  course: CourseItem;
  existingSources: NotebookSource[];
  allNotes: NoteItem[];
  createId?: () => string;
}): { nextSources: NotebookSource[]; changed: boolean } {
  const { course, existingSources, allNotes, createId = defaultMakeSourceId } = params;
  const notesById = new Map<string, NoteItem>(allNotes.map((n) => [n.id, n]));
  const courseNotes = sortNotesByRecency(
    allNotes.filter((n) => n.linkedCourseId === course.id)
  );

  const next: NotebookSource[] = [];
  let syllabusHandled = false;
  const seenNoteIds = new Set<string>();

  for (const src of existingSources) {
    if (src.kind === 'course' && src.refId === course.id) {
      if (!syllabusHandled) {
        next.push(buildCourseSyllabusSource(course, src.id, src.enabled, createId));
        syllabusHandled = true;
      }
      continue;
    }

    if (src.kind === 'note' && src.refId) {
      const liveNote = notesById.get(src.refId);
      // Drop deleted notes or notes that were unlinked/reassigned to a different course
      if (!liveNote || liveNote.linkedCourseId !== course.id) {
        continue;
      }
      if (!seenNoteIds.has(liveNote.id)) {
        next.push(buildCourseNoteSource(liveNote, src.id, src.enabled, createId));
        seenNoteIds.add(liveNote.id);
      }
      continue;
    }

    // Keep custom excerpts, Google Drive imports, or life lessons untouched
    next.push(src);
  }

  if (!syllabusHandled) {
    next.unshift(buildCourseSyllabusSource(course, undefined, true, createId));
  }

  for (const cNote of courseNotes) {
    if (seenNoteIds.has(cNote.id)) continue;
    next.push(buildCourseNoteSource(cNote, undefined, true, createId));
    seenNoteIds.add(cNote.id);
  }

  const bounded = next.slice(0, LIMITS.MAX_NOTEBOOK_SOURCES);
  return {
    nextSources: bounded,
    changed: !areNotebookSourcesEqual(existingSources, bounded),
  };
}
