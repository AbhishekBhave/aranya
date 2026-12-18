export type LifePillar = 'Vidya' | 'Karma' | 'Sharira' | 'Sanga' | 'Atman';

export type ActiveNoteCollection =
  | 'Course Notes'
  | 'Ventures & Work'
  | 'Essays & Drafts'
  | 'Meetings';

export type NoteCollection = ActiveNoteCollection | 'Operating Principles';

export type NavSection =
  | 'today'
  | 'planning'
  | 'projects'
  | 'study'
  | 'notes'
  | 'notebook'
  | 'journal'
  | 'integrations';

export const LIFE_PILLARS: {
  id: LifePillar;
  devanagari: string;
  subtitle: string;
}[] = [
  { id: 'Vidya', devanagari: 'विद्या', subtitle: 'Academics, CSE, research & technical mastery' },
  { id: 'Karma', devanagari: 'कर्म', subtitle: 'Ventures, internships, consulting & career' },
  { id: 'Sharira', devanagari: 'शरीर', subtitle: 'Strength training, running & vitality' },
  { id: 'Sanga', devanagari: 'संग', subtitle: 'Family, language, friendships & community' },
  { id: 'Atman', devanagari: 'आत्मन्', subtitle: 'Spirituality, philosophy, writing & self-mastery' },
];

export const ACTIVE_NOTE_COLLECTIONS: ActiveNoteCollection[] = [
  'Course Notes',
  'Ventures & Work',
  'Essays & Drafts',
  'Meetings',
];

export const NOTE_COLLECTIONS: NoteCollection[] = ACTIVE_NOTE_COLLECTIONS;

// Blueprint validation limits synchronized verbatim with firebase-blueprint.json & firestore.rules
export const LIMITS = {
  DISPLAY_NAME_MAX: 120,
  TASK_TITLE_MAX: 240,
  TASK_NOTES_MAX: 2000,
  BLOCK_TITLE_MAX: 200,
  GOAL_TITLE_MAX: 200,
  GOAL_DESC_MAX: 2000,
  COURSE_TITLE_MAX: 180,
  COURSE_CODE_MAX: 40,
  INSTRUCTOR_MAX: 120,
  LESSON_TITLE_MAX: 200,
  LESSON_INSIGHT_MAX: 15000,
  LESSON_CONTEXT_MAX: 3000,
  NOTE_TITLE_MAX: 200,
  NOTE_CONTENT_MAX: 50000,
  NOTEBOOK_TITLE_MAX: 180,
  NOTEBOOK_DESC_MAX: 500,
  NOTEBOOK_CUSTOM_SOURCE_MAX: 24000,
  CHAT_TITLE_MAX: 180,
  REFLECTION_MAX: 3000,
  GRATITUDE_MAX: 1000,
  PROJECT_TITLE_MAX: 180,
  PROJECT_SUMMARY_MAX: 2000,
  WEEKLY_REVIEW_TEXT_MAX: 4000,
  WEEKLY_AI_SYNTHESIS_MAX: 6000,
  MAX_SANKALPAS: 3,
  MAX_HABITS: 12,
  MAX_MILESTONES: 25,
  MAX_MODULES: 40,
  MAX_DRIVE_ATTACHMENTS: 15,
  MAX_NOTEBOOK_SOURCES: 25,
  MAX_NOTEBOOK_MESSAGES: 60,
  MAX_NOTEBOOK_ARTIFACTS: 20,
  MAX_CHAT_MESSAGES: 80,
  MAX_STUDY_CARDS: 120,
  MAX_STUDY_ATTEMPTS: 30,
  MAX_PROJECT_DELIVERABLES: 30,
} as const;

export interface HabitDefinition {
  id: string;
  label: string;
  pillar: LifePillar;
}

export interface UserProfile {
  ownerId: string;
  displayName?: string;
  showDevanagari: boolean;
  morningBannerCollapsed?: boolean;
  habits: HabitDefinition[];
  sankalpaIds: string[];
  releasedTriageIds?: string[];
  schoolSyncEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExternalRef {
  source: 'google-tasks' | 'microsoft-todo' | 'canvas' | 'gmail' | 'outlook';
  externalId: string;
  url?: string;
  courseLabel?: string;
  listId?: string;
}

export interface TaskItem {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  status: 'todo' | 'done';
  horizon: 'today' | 'week' | 'backlog';
  pillar: LifePillar;
  dueDate?: string;
  scheduledDay?: string;
  goalId?: string;
  courseId?: string;
  projectId?: string;
  focusMinutesLogged: number;
  externalRef?: ExternalRef;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FocusBlock {
  id: string;
  ownerId: string;
  title: string;
  dateKey: string;
  startTime: string;
  durationMins: number;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  linkedTaskId?: string;
  linkedGoalId?: string;
  linkedCourseId?: string;
  linkedProjectId?: string;
  resetBreakCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GoalMilestone {
  id: string;
  title: string;
  completed: boolean;
}

export interface GoalItem {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  horizon: 'quarterly' | 'yearly';
  pillar: LifePillar;
  targetDate?: string;
  status: 'active' | 'completed' | 'archived';
  targetFocusBlocks: number;
  completedFocusBlocks: number;
  milestones: GoalMilestone[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourseModule {
  id: string;
  title: string;
  completed: boolean;
  dueDate?: string;
  linkedNoteIds?: string[];
}

export interface CourseItem {
  id: string;
  ownerId: string;
  title: string;
  code?: string;
  kind: 'course' | 'skill';
  instructor?: string;
  canvasCourseId?: string;
  pillar: LifePillar;
  studyMinutesLogged: number;
  modules: CourseModule[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LifeLesson {
  id: string;
  ownerId: string;
  title: string;
  insight: string;
  context?: string;
  pillar: LifePillar;
  sourceKind?: 'reflection' | 'book' | 'note' | 'experience';
  pinned: boolean;
  revisitIntervalDays: number;
  nextRevisitAt: string;
  lastReviewedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveAttachment {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime?: string;
}

export interface NoteItem {
  id: string;
  ownerId: string;
  title: string;
  content: string;
  collection: NoteCollection;
  linkedCourseId?: string;
  linkedModuleId?: string;
  linkedGoalId?: string;
  linkedLessonId?: string;
  linkedProjectId?: string;
  driveAttachments: DriveAttachment[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotebookSource {
  id: string;
  kind: 'note' | 'course' | 'lesson' | 'custom';
  refId?: string;
  title: string;
  content: string;
  enabled: boolean;
}

export type ProposedWorkspaceAction =
  | {
      id: string;
      kind: 'create_task';
      title: string;
      notes?: string;
      horizon?: 'today' | 'week' | 'backlog';
      pillar?: LifePillar;
      dueDate?: string;
      goalId?: string;
      courseId?: string;
      projectId?: string;
      applied?: boolean;
    }
  | {
      id: string;
      kind: 'schedule_focus_block';
      title: string;
      dateKey?: string;
      startTime: string;
      durationMins: number;
      linkedTaskId?: string;
      linkedGoalId?: string;
      linkedCourseId?: string;
      linkedProjectId?: string;
      applied?: boolean;
    }
  | {
      id: string;
      kind: 'save_life_lesson';
      title: string;
      insight: string;
      context?: string;
      pillar: LifePillar;
      sourceKind?: 'reflection' | 'book' | 'note' | 'experience';
      revisitIntervalDays?: number;
      applied?: boolean;
    }
  | {
      id: string;
      kind: 'create_note';
      title: string;
      content: string;
      collection?: ActiveNoteCollection;
      linkedCourseId?: string;
      linkedModuleId?: string;
      linkedGoalId?: string;
      linkedProjectId?: string;
      applied?: boolean;
    };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAtIso: string;
  citations?: string[];
  proposedActions?: ProposedWorkspaceAction[];
}

export interface FlashcardItem {
  front: string;
  back: string;
  sourceRef?: string;
}

export type ImageGenerationMode = 'auto' | 'always' | 'off';

export interface NotebookArtifact {
  id: string;
  kind: 'study-guide' | 'briefing-outline' | 'flashcards' | 'visual-diagram';
  title: string;
  content?: string;
  flashcards?: FlashcardItem[];
  createdAtIso: string;
}

export interface NotebookItem {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  pillar: LifePillar;
  linkedCourseId?: string;
  sources: NotebookSource[];
  messages: ChatMessage[];
  artifacts: NotebookArtifact[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiChatThread {
  id: string;
  ownerId: string;
  title: string;
  includeWorkspaceContext: boolean;
  messages: ChatMessage[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyLog {
  id: string;
  ownerId: string;
  dateKey: string;
  completedHabitIds: string[];
  eveningReflection: string;
  gratitude?: string;
  sandhyaCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SrsCardItem {
  id: string;
  front: string;
  back: string;
  topic: string;
  sourceRef?: string;
  noteId?: string;
  moduleId?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextDueMs: number;
  lapses: number;
}

export interface StudyAttemptSummary {
  id: string;
  method: 'blurting' | 'practice-exam' | 'flashcards' | 'feynman' | 'concept-map';
  scorePct: number;
  durationMins: number;
  completedAtIso: string;
}

export interface StudyDeckItem {
  id: string;
  ownerId: string;
  title: string;
  courseId?: string;
  moduleId?: string;
  primaryNoteId?: string;
  cards: SrsCardItem[];
  recentAttempts: StudyAttemptSummary[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectDeliverable {
  id: string;
  title: string;
  completed: boolean;
  dueDate?: string;
}

export interface ProjectItem {
  id: string;
  ownerId: string;
  title: string;
  summary?: string;
  status: 'active' | 'paused' | 'completed';
  pillar: LifePillar;
  linkedGoalId?: string;
  targetDate?: string;
  focusMinutesLogged: number;
  deliverables: ProjectDeliverable[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WeeklyReviewItem {
  id: string;
  ownerId: string;
  weekStartKey: string;
  wins: string;
  frictions: string;
  nextPriorities: string[];
  aiSynthesis?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceDigestSankalpa {
  id: string;
  title: string;
  pillar: LifePillar;
  dueDate?: string;
}

export interface WorkspaceDigestTask {
  id: string;
  title: string;
  horizon: 'today' | 'week' | 'backlog';
  pillar: LifePillar;
  dueDate?: string;
  scheduledDay?: string;
  goalId?: string;
  courseId?: string;
  projectId?: string;
}

export interface WorkspaceDigestFocusBlock {
  id: string;
  title: string;
  dateKey: string;
  startTime: string;
  durationMins: number;
  status: FocusBlock['status'];
  linkedGoalId?: string;
  linkedCourseId?: string;
  linkedProjectId?: string;
}

export interface WorkspaceDigestGoal {
  id: string;
  title: string;
  horizon: 'quarterly' | 'yearly';
  pillar: LifePillar;
  status: GoalItem['status'];
  targetDate?: string;
  progress: string;
}

export interface WorkspaceDigestCourse {
  id: string;
  title: string;
  code?: string;
  kind: 'course' | 'skill';
  pillar: LifePillar;
  modules: string[];
}

export interface WorkspaceDigestProject {
  id: string;
  title: string;
  summary?: string;
  status: ProjectItem['status'];
  pillar: LifePillar;
  linkedGoalId?: string;
  targetDate?: string;
  deliverables: string[];
}

export interface WorkspaceDigestLesson {
  id: string;
  title: string;
  pillar: LifePillar;
  sourceKind?: LifeLesson['sourceKind'];
  pinned: boolean;
  insight: string;
}

export interface WorkspaceDigestNote {
  id: string;
  title: string;
  collection: NoteCollection;
  courseId?: string;
  projectId?: string;
  headings: string[];
  excerpt: string;
}

export interface WorkspaceDigestLog {
  dateKey: string;
  completedHabitsCount: number;
  eveningReflection: string;
  gratitude?: string;
}

export interface WorkspaceKnowledgeDigest {
  generatedAtIso: string;
  sankalpas: WorkspaceDigestSankalpa[];
  openTasks: WorkspaceDigestTask[];
  focusBlocks: WorkspaceDigestFocusBlock[];
  goals: WorkspaceDigestGoal[];
  courses: WorkspaceDigestCourse[];
  projects: WorkspaceDigestProject[];
  lifeLessons: WorkspaceDigestLesson[];
  notes: WorkspaceDigestNote[];
  recentLogs: WorkspaceDigestLog[];
}

export interface ImportedEvent {
  id: string;
  ownerId: string;
  title: string;
  source: 'canvas-ics' | 'outlook-ics' | 'ics';
  startIso: string;
  endIso: string;
  location?: string;
  description?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// --- Normalized BFF External Integration Types ---
export interface ExternalEvent {
  id: string;
  source: 'google-calendar' | 'outlook-calendar' | 'canvas' | 'ics';
  title: string;
  startIso: string;
  endIso: string;
  allDay?: boolean;
  location?: string;
  url?: string;
  courseLabel?: string;
}

export interface ExternalTask {
  id: string;
  source: 'google-tasks' | 'microsoft-todo' | 'canvas';
  listId: string;
  listTitle: string;
  title: string;
  status: 'todo' | 'done';
  dueDate?: string;
  notes?: string;
  url?: string;
  courseLabel?: string;
}

export interface ExternalTriageItem {
  id: string;
  source: 'gmail' | 'outlook-mail' | 'canvas';
  title: string;
  subtitle: string;
  snippet?: string;
  timestampIso: string;
  url?: string;
  urgency: 'normal' | 'soon' | 'overdue';
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime?: string;
}

export interface CanvasCourseSummary {
  id: string;
  name: string;
  courseCode: string;
  term?: string;
}

export interface ProviderHealth {
  connected: boolean;
  configured: boolean;
  error?: string;
  lastSyncedIso?: string;
}

export interface MicrosoftWebhookStatus {
  inboundEndpointUrl: string;
  webhookSecretConfigured: boolean;
  outboundTodoConfigured: boolean;
  outboundCalendarConfigured: boolean;
  syncedEventCount: number;
  syncedTaskCount: number;
  lastReceivedIso?: string;
}

export interface MicrosoftEmailBridgeStatus {
  gmailReceiverEmail: string;
  envSchoolEmail?: string;
  inboundSubjectTag: string;
  outboundTodoSubjectTag: string;
  outboundEventSubjectTag: string;
  syncedEventCount: number;
  syncedTaskCount: number;
  processedEmailCount: number;
  lastCheckedIso?: string;
  lastIngestedIso?: string;
  lastError?: string;
}

export interface EmailSyncRunResponse {
  checkedAtIso: string;
  newMessagesFound: number;
  upsertedCount: number;
  deletedCount: number;
  skippedCount: number;
  parseErrors: string[];
  throttled?: boolean;
  error?: string;
  syncedEventCount: number;
  syncedTaskCount: number;
  processedEmailCount: number;
}

export interface IntegrationsFeedResponse {
  syncedAtIso: string;
  health: {
    google: ProviderHealth;
    microsoft: ProviderHealth;
    canvas: ProviderHealth;
    gemini: ProviderHealth;
  };
  events: ExternalEvent[];
  tasks: ExternalTask[];
  triage: ExternalTriageItem[];
  driveFiles: DriveFileItem[];
  canvasCourses: CanvasCourseSummary[];
  setupInfo: {
    microsoftCallbackUrl: string;
    sharedMicrosoftCallbackUrl?: string;
    microsoftWebhook: MicrosoftWebhookStatus;
    microsoftEmailBridge: MicrosoftEmailBridgeStatus;
  };
}

export interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export interface ToastNotice {
  id: string;
  message: string;
  tone?: 'default' | 'success' | 'error';
  undoAction?: () => Promise<void> | void;
}
