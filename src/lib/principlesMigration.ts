import { LIMITS, type ActiveNoteCollection, type LifeLesson, type NoteItem } from '../types/aranya';

export interface OperatingPrincipleLessonInput {
  title: string;
  insight: string;
  context: string;
  sourceKind: NonNullable<LifeLesson['sourceKind']>;
  pillar: 'Atman';
  revisitIntervalDays: number;
}

export type OperatingPrincipleMigrationPlanItem =
  | {
      action: 'delete-after-lesson';
      note: NoteItem;
      lessonInput: OperatingPrincipleLessonInput;
    }
  | {
      action: 'refile-to-essays';
      note: NoteItem;
      targetCollection: Extract<ActiveNoteCollection, 'Essays & Drafts'>;
      lessonInput: OperatingPrincipleLessonInput;
    };

export function planOperatingPrinciplesMigration(
  notes: NoteItem[]
): OperatingPrincipleMigrationPlanItem[] {
  const plan: OperatingPrincipleMigrationPlanItem[] = [];

  for (const n of notes) {
    if (n.collection !== 'Operating Principles') continue;

    const trimmed = (n.content || '').trim();
    const title = (n.title || '').trim() || 'Untitled Principle';

    if (trimmed.length <= LIMITS.LESSON_INSIGHT_MAX) {
      plan.push({
        action: 'delete-after-lesson',
        note: n,
        lessonInput: {
          title: title.slice(0, LIMITS.LESSON_TITLE_MAX),
          insight: trimmed || title,
          context: 'Migrated from Operating Principles',
          sourceKind: 'note',
          pillar: 'Atman',
          revisitIntervalDays: 30,
        },
      });
    } else {
      plan.push({
        action: 'refile-to-essays',
        note: n,
        targetCollection: 'Essays & Drafts',
        lessonInput: {
          title: title.slice(0, LIMITS.LESSON_TITLE_MAX),
          insight: `${trimmed.slice(0, 1800).trim()}...\n\n[Full essay preserved in Essays & Drafts: ${title}]`,
          context: 'Migrated from Operating Principles',
          sourceKind: 'note',
          pillar: 'Atman',
          revisitIntervalDays: 30,
        },
      });
    }
  }

  return plan;
}
