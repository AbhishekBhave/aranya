import type {
  CourseItem,
  DailyLog,
  FocusBlock,
  GoalItem,
  LifeLesson,
  LifePillar,
  NoteItem,
  ProjectItem,
  TaskItem,
  WorkspaceKnowledgeDigest,
} from '../types/aranya';

const MAX_DIGEST_BYTES = 44 * 1024; // Strictly under 45 KB JSON budget

export interface BuildWorkspaceDigestParams {
  sankalpaIds?: string[];
  tasks?: TaskItem[];
  focusBlocks?: FocusBlock[];
  goals?: GoalItem[];
  courses?: CourseItem[];
  projects?: ProjectItem[];
  lifeLessons?: LifeLesson[];
  notes?: NoteItem[];
  dailyLogs?: DailyLog[];
  nowIso?: string;
}

function extractMarkdownHeadings(markdown: string, limit = 12): string[] {
  if (!markdown) return [];
  const headings: string[] = [];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (/^[ \t]*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(/^#{1,3}\s+(.+)$/);
    if (match) {
      const clean = match[1].replace(/[*`~]/g, '').trim();
      if (clean) headings.push(clean.slice(0, 120));
      if (headings.length >= limit) break;
    }
  }
  return headings;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function trimDigestToBudget(digest: WorkspaceKnowledgeDigest): WorkspaceKnowledgeDigest {
  const measure = () => utf8ByteLength(JSON.stringify(digest));
  if (measure() <= MAX_DIGEST_BYTES) return digest;

  // 1. Shrink note excerpts and lesson insights moderately before dropping records
  for (const n of digest.notes) {
    if (n.excerpt.length > 360) n.excerpt = n.excerpt.slice(0, 360);
  }
  for (const l of digest.lifeLessons) {
    if (l.insight.length > 300) l.insight = l.insight.slice(0, 300);
  }
  if (measure() <= MAX_DIGEST_BYTES) return digest;

  // 2. Progressively pop tail items across largest collections
  while (measure() > MAX_DIGEST_BYTES) {
    if (digest.notes.length > 8) {
      digest.notes.pop();
    } else if (digest.lifeLessons.length > 6) {
      digest.lifeLessons.pop();
    } else if (digest.openTasks.length > 10) {
      digest.openTasks.pop();
    } else if (digest.focusBlocks.length > 6) {
      digest.focusBlocks.pop();
    } else if (digest.recentLogs.length > 3) {
      digest.recentLogs.pop();
    } else if (digest.projects.length > 4) {
      digest.projects.pop();
    } else if (digest.goals.length > 4) {
      digest.goals.pop();
    } else if (digest.courses.length > 4) {
      digest.courses.pop();
    } else if (digest.notes.length > 0) {
      digest.notes.pop();
    } else if (digest.lifeLessons.length > 0) {
      digest.lifeLessons.pop();
    } else {
      break;
    }
  }

  return digest;
}

export function buildWorkspaceKnowledgeDigest(
  params: BuildWorkspaceDigestParams
): WorkspaceKnowledgeDigest {
  const tasks = params.tasks || [];
  const taskById = new Map<string, TaskItem>(tasks.map((t) => [t.id, t]));
  const sankalpaIds = params.sankalpaIds || [];

  const sankalpas = sankalpaIds
    .map((id) => taskById.get(id))
    .filter((t): t is TaskItem => Boolean(t))
    .slice(0, 3)
    .map((t) => ({
      id: t.id,
      title: t.title,
      pillar: t.pillar,
      ...(t.dueDate ? { dueDate: t.dueDate } : {}),
    }));

  const openTasks = tasks
    .filter((t) => t.status !== 'done')
    .slice(0, 50)
    .map((t) => ({
      id: t.id,
      title: t.title,
      horizon: t.horizon,
      pillar: t.pillar,
      ...(t.dueDate ? { dueDate: t.dueDate } : {}),
      ...(t.scheduledDay ? { scheduledDay: t.scheduledDay } : {}),
      ...(t.goalId ? { goalId: t.goalId } : {}),
      ...(t.courseId ? { courseId: t.courseId } : {}),
      ...(t.projectId ? { projectId: t.projectId } : {}),
    }));

  const focusBlocks = (params.focusBlocks || [])
    .filter((b) => b.status !== 'cancelled')
    .slice(-25)
    .map((b) => ({
      id: b.id,
      title: b.title,
      dateKey: b.dateKey,
      startTime: b.startTime,
      durationMins: b.durationMins,
      status: b.status,
      ...(b.linkedGoalId ? { linkedGoalId: b.linkedGoalId } : {}),
      ...(b.linkedCourseId ? { linkedCourseId: b.linkedCourseId } : {}),
      ...(b.linkedProjectId ? { linkedProjectId: b.linkedProjectId } : {}),
    }));

  const goals = (params.goals || [])
    .filter((g) => g.status !== 'archived')
    .slice(0, 20)
    .map((g) => ({
      id: g.id,
      title: g.title,
      horizon: g.horizon,
      pillar: g.pillar,
      status: g.status,
      ...(g.targetDate ? { targetDate: g.targetDate } : {}),
      progress: `${g.completedFocusBlocks}/${g.targetFocusBlocks} blocks`,
    }));

  const courses = (params.courses || []).slice(0, 20).map((c) => ({
    id: c.id,
    title: c.title,
    ...(c.code ? { code: c.code } : {}),
    kind: c.kind,
    pillar: c.pillar,
    modules: (c.modules || []).slice(0, 25).map((m) => m.title),
  }));

  const projects = (params.projects || [])
    .slice(0, 20)
    .map((p) => ({
      id: p.id,
      title: p.title,
      ...(p.summary ? { summary: p.summary.slice(0, 300) } : {}),
      status: p.status,
      pillar: p.pillar,
      ...(p.linkedGoalId ? { linkedGoalId: p.linkedGoalId } : {}),
      ...(p.targetDate ? { targetDate: p.targetDate } : {}),
      deliverables: (p.deliverables || []).slice(0, 15).map((d) => d.title),
    }));

  const lifeLessons = (params.lifeLessons || []).slice(0, 30).map((l) => ({
    id: l.id,
    title: l.title,
    pillar: l.pillar,
    ...(l.sourceKind ? { sourceKind: l.sourceKind } : {}),
    pinned: Boolean(l.pinned),
    insight: (l.insight || '').slice(0, 600),
  }));

  const notes = (params.notes || []).slice(0, 30).map((n) => ({
    id: n.id,
    title: n.title,
    collection: n.collection,
    ...(n.linkedCourseId ? { courseId: n.linkedCourseId } : {}),
    ...(n.linkedProjectId ? { projectId: n.linkedProjectId } : {}),
    headings: extractMarkdownHeadings(n.content || ''),
    excerpt: (n.content || '').slice(0, 900),
  }));

  const recentLogs = [...(params.dailyLogs || [])]
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    .slice(0, 10)
    .map((log) => ({
      dateKey: log.dateKey,
      completedHabitsCount: (log.completedHabitIds || []).length,
      eveningReflection: (log.eveningReflection || '').slice(0, 500),
      ...(log.gratitude ? { gratitude: log.gratitude.slice(0, 240) } : {}),
    }));

  return trimDigestToBudget({
    generatedAtIso: params.nowIso || new Date().toISOString(),
    sankalpas,
    openTasks,
    focusBlocks,
    goals,
    courses,
    projects,
    lifeLessons,
    notes,
    recentLogs,
  });
}

export interface WorkspaceDigestSearchHit {
  kind: 'note' | 'lesson' | 'course' | 'project' | 'task' | 'goal' | 'log';
  id: string;
  title: string;
  snippet: string;
  score: number;
  pillar?: LifePillar;
  meta?: Record<string, string | undefined>;
}

function tokenizeQuery(query: string): string[] {
  const raw = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const long = raw.filter((t) => t.length >= 2);
  return Array.from(new Set(long.length > 0 ? long : raw));
}

function scoreFields(
  queryLower: string,
  tokens: string[],
  title: string,
  secondary: string,
  body: string
): number {
  const tLower = title.toLowerCase();
  const sLower = secondary.toLowerCase();
  const bLower = body.toLowerCase();

  let score = 0;
  if (queryLower.length >= 3) {
    if (tLower.includes(queryLower)) score += 6;
    if (bLower.includes(queryLower) || sLower.includes(queryLower)) score += 3;
  }

  let matchedTokens = 0;
  for (const tok of tokens) {
    let tokenMatched = false;
    if (tLower.includes(tok)) {
      score += 4;
      tokenMatched = true;
    }
    if (sLower.includes(tok)) {
      score += 2.5;
      tokenMatched = true;
    }
    if (bLower.includes(tok)) {
      score += 1.5;
      tokenMatched = true;
    }
    if (tokenMatched) matchedTokens++;
  }

  // Bonus for covering all query tokens across the record
  if (tokens.length > 1 && matchedTokens === tokens.length) {
    score += 3;
  }

  return score;
}

export function searchWorkspaceDigest(
  digest: WorkspaceKnowledgeDigest,
  query: string,
  limit = 8
): WorkspaceDigestSearchHit[] {
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery || limit <= 0) return [];

  const queryLower = trimmedQuery.toLowerCase();
  const tokens = tokenizeQuery(trimmedQuery);
  if (tokens.length === 0) return [];

  const hits: WorkspaceDigestSearchHit[] = [];

  for (const note of digest.notes) {
    const score = scoreFields(
      queryLower,
      tokens,
      note.title,
      `${note.collection} ${note.headings.join(' ')}`,
      note.excerpt
    );
    if (score > 0) {
      hits.push({
        kind: 'note',
        id: note.id,
        title: note.title,
        snippet: note.excerpt.slice(0, 320),
        score,
        meta: {
          collection: note.collection,
          courseId: note.courseId,
          projectId: note.projectId,
        },
      });
    }
  }

  for (const lesson of digest.lifeLessons) {
    const score = scoreFields(
      queryLower,
      tokens,
      lesson.title,
      `${lesson.pillar} ${lesson.sourceKind || ''}`,
      lesson.insight
    );
    if (score > 0) {
      hits.push({
        kind: 'lesson',
        id: lesson.id,
        title: lesson.title,
        snippet: lesson.insight.slice(0, 320),
        score,
        pillar: lesson.pillar,
        meta: { sourceKind: lesson.sourceKind },
      });
    }
  }

  for (const course of digest.courses) {
    const modulesText = course.modules.join(', ');
    const score = scoreFields(
      queryLower,
      tokens,
      `${course.code ? `${course.code} ` : ''}${course.title}`,
      course.pillar,
      modulesText
    );
    if (score > 0) {
      hits.push({
        kind: 'course',
        id: course.id,
        title: course.code ? `${course.code} · ${course.title}` : course.title,
        snippet: modulesText.slice(0, 320) || `${course.kind} (${course.pillar})`,
        score,
        pillar: course.pillar,
      });
    }
  }

  for (const project of digest.projects) {
    const delivText = project.deliverables.join(', ');
    const body = [project.summary || '', delivText].filter(Boolean).join(' — ');
    const score = scoreFields(
      queryLower,
      tokens,
      project.title,
      `${project.status} ${project.pillar}`,
      body
    );
    if (score > 0) {
      hits.push({
        kind: 'project',
        id: project.id,
        title: project.title,
        snippet: body.slice(0, 320) || `${project.status} project`,
        score,
        pillar: project.pillar,
        meta: { status: project.status, linkedGoalId: project.linkedGoalId },
      });
    }
  }

  for (const task of digest.openTasks) {
    const score = scoreFields(
      queryLower,
      tokens,
      task.title,
      `${task.horizon} ${task.pillar}`,
      task.dueDate || task.scheduledDay || ''
    );
    if (score > 0) {
      hits.push({
        kind: 'task',
        id: task.id,
        title: task.title,
        snippet: `Horizon: ${task.horizon}${task.dueDate ? ` · Due ${task.dueDate}` : ''}`,
        score,
        pillar: task.pillar,
        meta: { courseId: task.courseId, projectId: task.projectId, goalId: task.goalId },
      });
    }
  }

  for (const goal of digest.goals) {
    const score = scoreFields(
      queryLower,
      tokens,
      goal.title,
      `${goal.horizon} ${goal.pillar}`,
      goal.progress
    );
    if (score > 0) {
      hits.push({
        kind: 'goal',
        id: goal.id,
        title: goal.title,
        snippet: `${goal.horizon} goal · ${goal.progress}`,
        score,
        pillar: goal.pillar,
      });
    }
  }

  for (const log of digest.recentLogs) {
    const body = [log.eveningReflection, log.gratitude || ''].filter(Boolean).join(' · ');
    const score = scoreFields(
      queryLower,
      tokens,
      `Sandhya Log ${log.dateKey}`,
      log.dateKey,
      body
    );
    if (score > 0) {
      hits.push({
        kind: 'log',
        id: log.dateKey,
        title: `Journal ${log.dateKey}`,
        snippet: body.slice(0, 320),
        score,
        meta: { dateKey: log.dateKey },
      });
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
