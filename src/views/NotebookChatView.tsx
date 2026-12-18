import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  BookOpen,
  Check,
  CloudUpload,
  Copy,
  Download,
  FilePlus2,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LIMITS,
  type AiChatThread,
  type ChatMessage,
  type CourseItem,
  type DailyLog,
  type DriveFileItem,
  type ExternalTriageItem,
  type GoalItem,
  type ImageGenerationMode,
  type LifeLesson,
  type NoteCollection,
  type NoteItem,
  type NotebookArtifact,
  type NotebookItem,
  type NotebookSource,
  type ProjectItem,
  type ProposedWorkspaceAction,
  type TaskItem,
} from '../types/aranya';
import { makeSafeId } from '../lib/firestore';
import {
  exportDriveDocContent,
  extractNoteFromFile,
  generateNotebookStudioArtifact,
  searchDriveFiles,
  streamGeminiChat,
  streamNotebookQuery,
  syncNotebookDocToDrive,
} from '../lib/api';
import { buildWorkspaceKnowledgeDigest } from '../lib/workspaceDigest';
import { ARANYA_EASE, ARANYA_SPRING } from '../components/MotionPrimitives';
import { RichMarkdown } from '../components/RichMarkdown';
import { FlashcardStage3D } from '../components/dynamics/FlashcardStage3D';
import { NotebookCitationPreviewModal } from '../components/NotebookCitationPreviewModal';
import { ChatActionProposalCard } from '../components/ChatActionProposalCard';

const IMAGE_MODE_META: Record<
  ImageGenerationMode,
  { label: string; title: string; className: string }
> = {
  auto: {
    label: 'Visuals: Auto',
    title: 'Gemini automatically generates diagrams or images when helpful or requested',
    className: 'bg-[#E5EFE9] border-[#2D4A3E]/30 text-[#2D4A3E]',
  },
  always: {
    label: 'Visuals: Force Image',
    title: 'Always generate an image or diagram with Gemini Nano Banana 2.1 for this prompt',
    className: 'bg-[#F6E9E4] border-[#A84B2F]/40 text-[#A84B2F]',
  },
  off: {
    label: 'Math & Text Only',
    title: 'Disable image generation and reply with formatted text and LaTeX equations only',
    className: 'bg-[#F7F4EC] border-[#E2DBD0] text-[#5E635C]',
  },
};

function nextImageMode(mode: ImageGenerationMode): ImageGenerationMode {
  if (mode === 'auto') return 'always';
  if (mode === 'always') return 'off';
  return 'auto';
}

function extractClaimContext(markdown: string, citedTitle: string): string {
  if (!markdown) return '';
  const needle = citedTitle.trim().toLowerCase();
  if (!needle) return markdown.slice(0, 600);
  const paragraphs = markdown.split(/\n{2,}/);
  const match = paragraphs.find((p) => p.toLowerCase().includes(needle));
  if (match) return match.slice(0, 900);
  const line = markdown.split('\n').find((l) => l.toLowerCase().includes(needle));
  return (line || markdown).slice(0, 700);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isSupportedSourceFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.pdf') ||
    lower.endsWith('.docx') ||
    lower.endsWith('.md') ||
    lower.endsWith('.txt') ||
    file.type === 'application/pdf' ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    file.type.startsWith('text/')
  );
}

interface NotebookChatViewProps {
  showDevanagari: boolean;
  notebooks: NotebookItem[];
  aiChats: AiChatThread[];
  notes: NoteItem[];
  courses: CourseItem[];
  projects?: ProjectItem[];
  lifeLessons: LifeLesson[];
  goals: GoalItem[];
  tasks: TaskItem[];
  dailyLogs?: DailyLog[];
  sankalpaIds: string[];
  externalTriage: ExternalTriageItem[];
  driveFiles: DriveFileItem[];
  googleConnected: boolean;
  selectedNotebookId: string | null;
  onSelectNotebookId: (id: string | null) => void;
  onCreateNotebook: (title: string) => Promise<string>;
  onRenameNotebook?: (notebookId: string, title: string) => Promise<void>;
  onUpdateNotebookSources: (notebookId: string, sources: NotebookSource[]) => Promise<void>;
  onDenoteNoteToCourse?: (noteId: string, courseId: string) => Promise<void>;
  onUnlinkNoteFromCourse?: (noteId: string) => Promise<void>;
  onUpdateNotebookMessages: (notebookId: string, messages: ChatMessage[]) => Promise<void>;
  onUpdateNotebookArtifacts: (notebookId: string, artifacts: NotebookArtifact[]) => Promise<void>;
  onDeleteNotebook: (notebookId: string) => Promise<void>;
  onSaveArtifactAsNote: (
    title: string,
    content: string,
    collection: NoteCollection,
    linkedCourseId?: string
  ) => Promise<string | void>;
  onOpenNoteFromCitation?: (noteId: string) => void;
  onExportFlashcardsToStudyDeck?: (params: {
    notebook: NotebookItem;
    artifact: NotebookArtifact;
  }) => Promise<void>;
  onCreateTaskFromChat?: (title: string) => Promise<void>;
  onCreateChat: (title?: string) => Promise<string>;
  onRenameChat?: (chatId: string, title: string) => Promise<void>;
  onUpdateChatMessages: (chatId: string, messages: ChatMessage[], title?: string) => Promise<void>;
  onToggleChatContext: (chatId: string, include: boolean) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onApplyProposedAction?: (action: ProposedWorkspaceAction) => Promise<void>;
  onNotify: (msg: string, tone?: 'default' | 'success' | 'error') => void;
}

export function NotebookChatView({
  showDevanagari,
  notebooks,
  aiChats,
  notes,
  courses,
  projects,
  lifeLessons,
  goals,
  tasks,
  dailyLogs,
  sankalpaIds,
  externalTriage,
  driveFiles,
  googleConnected,
  selectedNotebookId,
  onSelectNotebookId,
  onCreateNotebook,
  onRenameNotebook,
  onUpdateNotebookSources,
  onDenoteNoteToCourse,
  onUnlinkNoteFromCourse,
  onUpdateNotebookMessages,
  onUpdateNotebookArtifacts,
  onDeleteNotebook,
  onSaveArtifactAsNote,
  onOpenNoteFromCitation,
  onExportFlashcardsToStudyDeck,
  onCreateChat,
  onRenameChat,
  onUpdateChatMessages,
  onToggleChatContext,
  onDeleteChat,
  onApplyProposedAction,
  onNotify,
}: NotebookChatViewProps) {
  const [studioMode, setStudioMode] = useState<'notebook' | 'chat'>('notebook');

  // --- Notebook State ---
  const [newNotebookTitle, setNewNotebookTitle] = useState('');
  const [editingNotebookId, setEditingNotebookId] = useState<string | null>(null);
  const [editingNotebookTitle, setEditingNotebookTitle] = useState('');
  const [showAddSource, setShowAddSource] = useState(false);
  const [customSourceTitle, setCustomSourceTitle] = useState('');
  const [customSourceText, setCustomSourceText] = useState('');
  const [saveDroppedToCourseNotes, setSaveDroppedToCourseNotes] = useState(false);
  const [isDraggingSourceFile, setIsDraggingSourceFile] = useState(false);
  const [uploadingSourceFile, setUploadingSourceFile] = useState(false);
  const [nbQuestion, setNbQuestion] = useState('');
  const [nbStreamingText, setNbStreamingText] = useState('');
  const [nbStatus, setNbStatus] = useState('');
  const [nbImageMode, setNbImageMode] = useState<ImageGenerationMode>('auto');
  const [nbBusy, setNbBusy] = useState(false);
  const [studioDrawerOpen, setStudioDrawerOpen] = useState(false);
  const [studioGenerating, setStudioGenerating] = useState<string | null>(null);
  const [exportingDeckArtifactId, setExportingDeckArtifactId] = useState<string | null>(null);
  const [exportedDeckArtifactIds, setExportedDeckArtifactIds] = useState<string[]>([]);
  const [citationPreview, setCitationPreview] = useState<{
    title: string;
    claimContext?: string;
  } | null>(null);
  const [syncingDriveNb, setSyncingDriveNb] = useState(false);
  const [syncedDriveUrl, setSyncedDriveUrl] = useState<string | null>(null);
  const [importingDriveSrcId, setImportingDriveSrcId] = useState<string | null>(null);
  const [nbDriveQuery, setNbDriveQuery] = useState('');
  const [nbDriveResults, setNbDriveResults] = useState<DriveFileItem[] | null>(null);
  const [searchingNbDrive, setSearchingNbDrive] = useState(false);
  const nbAbortRef = useRef<AbortController | null>(null);
  const nbScrollRef = useRef<HTMLDivElement | null>(null);
  const sourceFileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Chat State ---
  const [selectedChatId, setSelectedChatId] = useState<string | null>(aiChats[0]?.id || null);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingChatTitle, setEditingChatTitle] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatStreamingText, setChatStreamingText] = useState('');
  const [chatStreamingProposedActions, setChatStreamingProposedActions] = useState<
    ProposedWorkspaceAction[]
  >([]);
  const [chatStatus, setChatStatus] = useState('');
  const [chatImageMode, setChatImageMode] = useState<ImageGenerationMode>('auto');
  const [chatBusy, setChatBusy] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const chatAbortRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeNotebook = useMemo(
    () => notebooks.find((n) => n.id === selectedNotebookId) || notebooks[0] || null,
    [notebooks, selectedNotebookId]
  );

  const activeNotebookCourse = useMemo(
    () =>
      activeNotebook?.linkedCourseId
        ? courses.find((c) => c.id === activeNotebook.linkedCourseId) || null
        : null,
    [activeNotebook?.linkedCourseId, courses]
  );

  const activeChat = useMemo(
    () => aiChats.find((c) => c.id === selectedChatId) || aiChats[0] || null,
    [aiChats, selectedChatId]
  );

  // Compact workspace context snapshot for Aranya Companion Chat
  const workspaceContextSnapshot = useMemo(() => {
    const sankalpas = sankalpaIds
      .map((id) => tasks.find((t) => t.id === id))
      .filter((t): t is TaskItem => Boolean(t))
      .map((t) => `- [${t.status}] ${t.title} (${t.pillar})`);
    const openTasks = tasks
      .filter((t) => t.status === 'todo')
      .slice(0, 12)
      .map((t) => `- ${t.title} (${t.horizon}, ${t.pillar}${t.dueDate ? `, due ${t.dueDate}` : ''})`);
    const activeGoals = goals
      .filter((g) => g.status === 'active')
      .slice(0, 8)
      .map(
        (g) =>
          `- ${g.title} (${g.horizon}, ${g.pillar}, Effort: ${g.completedFocusBlocks}/${g.targetFocusBlocks} blocks, Milestones: ${
            g.milestones.filter((m) => m.completed).length
          }/${g.milestones.length})`
      );
    const activeCourses = courses
      .slice(0, 8)
      .map((c) => `- ${c.code ? `${c.code}: ` : ''}${c.title} (${c.kind})`);
    const deadlines = externalTriage
      .slice(0, 6)
      .map((t) => `- [${t.source}] ${t.title} (${t.subtitle})`);

    return [
      `Today's Sankalpas:\n${sankalpas.join('\n') || 'None pinned yet.'}`,
      `Open Tasks:\n${openTasks.join('\n') || 'None'}`,
      `Active Goals:\n${activeGoals.join('\n') || 'None'}`,
      `Courses & Skills:\n${activeCourses.join('\n') || 'None'}`,
      `Incoming Triage & Deadlines:\n${deadlines.join('\n') || 'None'}`,
    ].join('\n\n');
  }, [sankalpaIds, tasks, goals, courses, externalTriage]);

  const workspaceDigest = useMemo(
    () =>
      buildWorkspaceKnowledgeDigest({
        sankalpaIds,
        tasks,
        goals,
        courses,
        projects,
        lifeLessons,
        notes,
        dailyLogs,
      }),
    [sankalpaIds, tasks, goals, courses, projects, lifeLessons, notes, dailyLogs]
  );

  useEffect(() => {
    if (!studioDrawerOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        setStudioDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [studioDrawerOpen]);

  const handleCreateNotebookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotebookTitle.trim()) return;
    const id = await onCreateNotebook(newNotebookTitle.trim());
    onSelectNotebookId(id);
    setNewNotebookTitle('');
  };

  const handleCommitNotebookRename = async (notebookId: string) => {
    const trimmed = editingNotebookTitle.trim();
    setEditingNotebookId(null);
    if (!trimmed || !onRenameNotebook) return;
    const current = notebooks.find((n) => n.id === notebookId);
    if (current && current.title === trimmed) return;
    try {
      await onRenameNotebook(notebookId, trimmed);
      onNotify('Notebook renamed.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not rename notebook', 'error');
    }
  };

  const handleCommitChatRename = async (chatId: string) => {
    const trimmed = editingChatTitle.trim();
    setEditingChatId(null);
    if (!trimmed || !onRenameChat) return;
    const current = aiChats.find((c) => c.id === chatId);
    if (current && current.title === trimmed) return;
    try {
      await onRenameChat(chatId, trimmed);
      onNotify('Thread renamed.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not rename thread', 'error');
    }
  };

  const handleToggleSource = async (sourceId: string) => {
    if (!activeNotebook) return;
    const next = activeNotebook.sources.map((s) =>
      s.id === sourceId ? { ...s, enabled: !s.enabled } : s
    );
    await onUpdateNotebookSources(activeNotebook.id, next);
  };

  const handleRemoveSource = async (sourceId: string) => {
    if (!activeNotebook) return;
    const targetSrc = activeNotebook.sources.find((s) => s.id === sourceId);
    const next = activeNotebook.sources.filter((s) => s.id !== sourceId);
    await onUpdateNotebookSources(activeNotebook.id, next);

    // If removing an auto-synced course note from a Course Notebook, also unlink it from the course
    if (
      activeNotebook.linkedCourseId &&
      targetSrc?.kind === 'note' &&
      targetSrc.refId &&
      onUnlinkNoteFromCourse
    ) {
      const linkedNote = notes.find((n) => n.id === targetSrc.refId);
      if (linkedNote && linkedNote.linkedCourseId === activeNotebook.linkedCourseId) {
        await onUnlinkNoteFromCourse(linkedNote.id);
      }
    }
  };

  const handleAttachExistingNote = async (note: NoteItem) => {
    if (!activeNotebook) return;
    if (activeNotebook.sources.some((s) => s.refId === note.id)) return;
    const next: NotebookSource[] = [
      ...activeNotebook.sources,
      {
        id: makeSafeId('src'),
        kind: 'note',
        refId: note.id,
        title: note.title,
        content: note.content || '(Empty note)',
        enabled: true,
      },
    ];
    await onUpdateNotebookSources(activeNotebook.id, next);
    if (
      activeNotebook.linkedCourseId &&
      note.linkedCourseId !== activeNotebook.linkedCourseId &&
      onDenoteNoteToCourse
    ) {
      await onDenoteNoteToCourse(note.id, activeNotebook.linkedCourseId);
    }
  };

  const handleAttachCourse = async (course: CourseItem) => {
    if (!activeNotebook) return;
    if (activeNotebook.sources.some((s) => s.refId === course.id)) return;
    const syllabusText = [
      `Course: ${course.code ? `${course.code} — ` : ''}${course.title}`,
      course.instructor ? `Instructor: ${course.instructor}` : '',
      `Modules:\n${course.modules
        .map((m) => `- [${m.completed ? 'x' : ' '}] ${m.title}`)
        .join('\n') || 'No modules listed yet.'}`,
    ]
      .filter(Boolean)
      .join('\n');
    const next: NotebookSource[] = [
      ...activeNotebook.sources,
      {
        id: makeSafeId('src'),
        kind: 'course',
        refId: course.id,
        title: course.code ? `${course.code} · ${course.title}` : course.title,
        content: syllabusText,
        enabled: true,
      },
    ];
    await onUpdateNotebookSources(activeNotebook.id, next);
  };

  const handleAttachLesson = async (lesson: LifeLesson) => {
    if (!activeNotebook) return;
    if (activeNotebook.sources.some((s) => s.refId === lesson.id)) return;
    const next: NotebookSource[] = [
      ...activeNotebook.sources,
      {
        id: makeSafeId('src'),
        kind: 'lesson',
        refId: lesson.id,
        title: lesson.title,
        content: `${lesson.insight}${lesson.context ? `\n\nContext: ${lesson.context}` : ''}`,
        enabled: true,
      },
    ];
    await onUpdateNotebookSources(activeNotebook.id, next);
  };

  const handleAddCustomSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNotebook || !customSourceTitle.trim() || !customSourceText.trim()) return;
    const next: NotebookSource[] = [
      ...activeNotebook.sources,
      {
        id: makeSafeId('src'),
        kind: 'custom',
        title: customSourceTitle.trim().slice(0, 120),
        content: customSourceText.trim().slice(0, LIMITS.NOTEBOOK_CUSTOM_SOURCE_MAX),
        enabled: true,
      },
    ];
    await onUpdateNotebookSources(activeNotebook.id, next);
    setCustomSourceTitle('');
    setCustomSourceText('');
    setShowAddSource(false);
  };

  const handleSourceFilesUpload = async (fileList: FileList | File[]) => {
    if (!activeNotebook || uploadingSourceFile) return;
    const files = Array.from(fileList).filter(isSupportedSourceFile);
    if (files.length === 0) {
      onNotify('Please choose .pdf, .docx, .md, or .txt files.', 'error');
      return;
    }

    const remainingSlots = LIMITS.MAX_NOTEBOOK_SOURCES - activeNotebook.sources.length;
    if (remainingSlots <= 0) {
      onNotify(`Source limit (${LIMITS.MAX_NOTEBOOK_SOURCES}) reached for this notebook.`, 'error');
      return;
    }

    const batch = files.slice(0, remainingSlots);
    setUploadingSourceFile(true);

    try {
      const customSourcesToAdd: NotebookSource[] = [];
      const noteSourcesToAdd: NotebookSource[] = [];
      const failedNames: string[] = [];
      let savedNotesCount = 0;

      for (const file of batch) {
        try {
          const lower = file.name.toLowerCase();
          const isPlainText =
            file.type.startsWith('text/') ||
            lower.endsWith('.md') ||
            lower.endsWith('.txt');

          let extractedTitle = file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Source';
          let extractedContent = '';

          if (isPlainText) {
            extractedContent = (await file.text()).trim();
          } else {
            const buffer = await file.arrayBuffer();
            const base64Data = arrayBufferToBase64(buffer);
            const extracted = await extractNoteFromFile({
              filename: file.name,
              mimeType: file.type || 'application/octet-stream',
              base64Data,
            });
            extractedTitle = extracted.title || extractedTitle;
            extractedContent = (extracted.content || '').trim();
          }

          if (!extractedContent) {
            failedNames.push(file.name);
            continue;
          }

          if (saveDroppedToCourseNotes && activeNotebook.linkedCourseId) {
            const maybeNoteId = await onSaveArtifactAsNote(
              extractedTitle.slice(0, LIMITS.NOTE_TITLE_MAX),
              extractedContent.slice(0, LIMITS.NOTE_CONTENT_MAX),
              'Course Notes',
              activeNotebook.linkedCourseId
            );
            savedNotesCount++;
            if (typeof maybeNoteId === 'string' && maybeNoteId) {
              noteSourcesToAdd.push({
                id: makeSafeId('src'),
                kind: 'note',
                refId: maybeNoteId,
                title: extractedTitle.slice(0, 120),
                content: extractedContent.slice(0, LIMITS.NOTEBOOK_CUSTOM_SOURCE_MAX),
                enabled: true,
              });
            }
          } else {
            customSourcesToAdd.push({
              id: makeSafeId('src'),
              kind: 'custom',
              title: extractedTitle.slice(0, 120),
              content: extractedContent.slice(0, LIMITS.NOTEBOOK_CUSTOM_SOURCE_MAX),
              enabled: true,
            });
          }
        } catch {
          failedNames.push(file.name);
        }
      }

      const toAppend = [...customSourcesToAdd, ...noteSourcesToAdd].filter(
        (candidate) =>
          !candidate.refId || !activeNotebook.sources.some((s) => s.refId === candidate.refId)
      );

      if (toAppend.length > 0) {
        await onUpdateNotebookSources(activeNotebook.id, [
          ...activeNotebook.sources,
          ...toAppend,
        ]);
      }

      const addedCount = customSourcesToAdd.length + savedNotesCount;
      if (addedCount > 0 && failedNames.length === 0) {
        onNotify(
          `Added ${addedCount} ${addedCount === 1 ? 'source' : 'sources'}${
            savedNotesCount > 0 ? ' and saved to Course Notes' : ''
          }.`,
          'success'
        );
      } else if (failedNames.length > 0) {
        onNotify(
          `Added ${addedCount} of ${batch.length} files. Failed: ${failedNames.join(', ')}`,
          'error'
        );
      }
    } finally {
      setUploadingSourceFile(false);
      if (sourceFileInputRef.current) {
        sourceFileInputRef.current.value = '';
      }
    }
  };

  // Auto-scroll Notebook Q&A stream smoothly near bottom
  useEffect(() => {
    const el = nbScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 160) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeNotebook?.messages.length, nbStreamingText]);

  // Auto-scroll chat to bottom when messages or streaming text update
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeChat?.messages.length, chatStreamingText, chatStreamingProposedActions.length]);

  // Auto-resize interactive chat bar textarea
  useEffect(() => {
    const ta = chatTextareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(160, Math.max(44, ta.scrollHeight))}px`;
  }, [chatInput]);

  const handleSearchNbDrive = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!nbDriveQuery.trim()) {
      setNbDriveResults(null);
      return;
    }
    setSearchingNbDrive(true);
    try {
      const files = await searchDriveFiles(nbDriveQuery);
      setNbDriveResults(files);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Drive search failed', 'error');
    } finally {
      setSearchingNbDrive(false);
    }
  };

  const handleImportDriveSource = async (file: DriveFileItem) => {
    if (!activeNotebook) return;
    if (activeNotebook.sources.some((s) => s.refId === file.id)) return;
    setImportingDriveSrcId(file.id);
    try {
      const exported = await exportDriveDocContent(file.id);
      const next: NotebookSource[] = [
        ...activeNotebook.sources,
        {
          id: makeSafeId('src'),
          kind: 'custom',
          refId: file.id,
          title: exported.title || file.name,
          content: (exported.content || '(Empty Drive doc)').slice(
            0,
            LIMITS.NOTEBOOK_CUSTOM_SOURCE_MAX
          ),
          enabled: true,
        },
      ];
      await onUpdateNotebookSources(activeNotebook.id, next);
      onNotify(`Imported "${exported.title}" from Drive`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Drive import failed', 'error');
    } finally {
      setImportingDriveSrcId(null);
    }
  };

  const handleSyncNotebookToDrive = async () => {
    if (!activeNotebook) return;
    const enabled = activeNotebook.sources.filter((s) => s.enabled);
    if (enabled.length === 0) {
      onNotify('Enable at least one source to sync to Google Drive / NotebookLM.', 'error');
      return;
    }
    setSyncingDriveNb(true);
    try {
      const compiled = [
        `# ${activeNotebook.title}`,
        `Synced from Aranya Research Notebook (${new Date().toISOString().slice(0, 10)})`,
        '',
        ...enabled.map((s) => `## ${s.title} (${s.kind})\n\n${s.content}`),
      ].join('\n\n');
      const result = await syncNotebookDocToDrive({
        title: `Aranya · ${activeNotebook.title}`,
        content: compiled,
      });
      setSyncedDriveUrl(result.file.webViewLink || 'https://notebooklm.google.com');
      onNotify(
        result.updated
          ? 'Updated Google Doc in "Aranya Notebooks" Drive folder'
          : 'Created Google Doc in "Aranya Notebooks" Drive folder',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not sync to Google Drive', 'error');
    } finally {
      setSyncingDriveNb(false);
    }
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      onNotify('Could not copy to clipboard', 'error');
    }
  };

  const handleDeleteNotebookMessage = async (messageId: string) => {
    if (!activeNotebook) return;
    const next = activeNotebook.messages.filter((m) => m.id !== messageId);
    await onUpdateNotebookMessages(activeNotebook.id, next);
  };

  const handleDeleteNotebookArtifact = async (artifactId: string) => {
    if (!activeNotebook) return;
    const next = activeNotebook.artifacts.filter((a) => a.id !== artifactId);
    await onUpdateNotebookArtifacts(activeNotebook.id, next);
    onNotify('Artifact removed.');
  };

  const handleAskNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNotebook || !nbQuestion.trim() || nbBusy) return;
    const enabledSources = activeNotebook.sources.filter((s) => s.enabled);
    if (enabledSources.length === 0) {
      onNotify('Enable or attach at least one source in this notebook first.', 'error');
      return;
    }

    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: nbQuestion.trim(),
      createdAtIso: new Date().toISOString(),
    };
    const nextWithUser = [...activeNotebook.messages, userMsg];
    setNbQuestion('');
    setNbBusy(true);
    setNbStreamingText('');
    setNbStatus('');
    const controller = new AbortController();
    nbAbortRef.current = controller;

    try {
      await onUpdateNotebookMessages(activeNotebook.id, nextWithUser);
      const reply = await streamNotebookQuery(
        {
          notebookTitle: activeNotebook.title,
          sources: enabledSources.map((s) => ({
            title: s.title,
            kind: s.kind,
            content: s.content,
          })),
          history: activeNotebook.messages.map((m) => ({ role: m.role, content: m.content })),
          question: userMsg.content,
          imageMode: nbImageMode,
        },
        (acc) => {
          setNbStatus('');
          setNbStreamingText(acc);
        },
        controller.signal,
        (status) => setNbStatus(status)
      );

      const assistantMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'assistant',
        content: reply || 'No response generated.',
        createdAtIso: new Date().toISOString(),
      };
      await onUpdateNotebookMessages(activeNotebook.id, [...nextWithUser, assistantMsg]);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onNotify(err instanceof Error ? err.message : 'Notebook query failed', 'error');
      }
    } finally {
      nbAbortRef.current = null;
      setNbStreamingText('');
      setNbStatus('');
      setNbBusy(false);
    }
  };

  const handleRunStudioGenerator = async (
    kind: 'study-guide' | 'briefing-outline' | 'flashcards' | 'visual-diagram'
  ) => {
    if (!activeNotebook || studioGenerating) return;
    const enabledSources = activeNotebook.sources.filter((s) => s.enabled);
    if (enabledSources.length === 0) {
      onNotify('Add and enable at least one source before synthesizing.', 'error');
      return;
    }

    setStudioGenerating(kind);
    try {
      const result = await generateNotebookStudioArtifact({
        notebookTitle: activeNotebook.title,
        kind,
        sources: enabledSources.map((s) => ({
          title: s.title,
          kind: s.kind,
          content: s.content,
        })),
      });
      const artifact: NotebookArtifact = {
        id: makeSafeId('art'),
        kind: result.kind,
        title: result.title,
        content: result.content,
        flashcards: result.flashcards,
        createdAtIso: new Date().toISOString(),
      };
      await onUpdateNotebookArtifacts(activeNotebook.id, [
        artifact,
        ...activeNotebook.artifacts,
      ]);
      onNotify(`${result.title} generated`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Studio generation failed', 'error');
    } finally {
      setStudioGenerating(null);
    }
  };

  const handleExportArtifactToStudyDeck = async (artifact: NotebookArtifact) => {
    if (!activeNotebook || !onExportFlashcardsToStudyDeck || exportingDeckArtifactId) return;
    setExportingDeckArtifactId(artifact.id);
    try {
      await onExportFlashcardsToStudyDeck({ notebook: activeNotebook, artifact });
      setExportedDeckArtifactIds((prev) =>
        prev.includes(artifact.id) ? prev : [...prev, artifact.id]
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not push flashcards to Study Deck',
        'error'
      );
    } finally {
      setExportingDeckArtifactId(null);
    }
  };

  // --- Aranya Companion Chat Handlers ---
  const handleDeleteChatMessage = async (messageId: string) => {
    if (!activeChat) return;
    const next = activeChat.messages.filter((m) => m.id !== messageId);
    await onUpdateChatMessages(activeChat.id, next, activeChat.title);
  };

  const handleApplyMessageAction = async (
    messageId: string,
    action: ProposedWorkspaceAction
  ) => {
    if (!activeChat || !onApplyProposedAction) {
      onNotify('Action handler is unavailable right now.', 'error');
      return;
    }
    try {
      await onApplyProposedAction(action);
      const updatedMessages = activeChat.messages.map((msg) => {
        if (msg.id !== messageId || !msg.proposedActions) return msg;
        return {
          ...msg,
          proposedActions: msg.proposedActions.map((a) =>
            a.id === action.id ? { ...a, applied: true } : a
          ),
        };
      });
      await onUpdateChatMessages(activeChat.id, updatedMessages, activeChat.title);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not apply action', 'error');
    }
  };

  const handleApplyAllMessageActions = async (
    messageId: string,
    actionsToApply: ProposedWorkspaceAction[]
  ) => {
    if (!activeChat || !onApplyProposedAction) {
      onNotify('Action handler is unavailable right now.', 'error');
      return;
    }
    const succeededIds = new Set<string>();
    let firstError: string | null = null;
    for (const action of actionsToApply) {
      try {
        await onApplyProposedAction(action);
        succeededIds.add(action.id);
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : 'Could not apply action';
        }
      }
    }

    if (succeededIds.size > 0) {
      const updatedMessages = activeChat.messages.map((msg) => {
        if (msg.id !== messageId || !msg.proposedActions) return msg;
        return {
          ...msg,
          proposedActions: msg.proposedActions.map((a) =>
            succeededIds.has(a.id) ? { ...a, applied: true } : a
          ),
        };
      });
      await onUpdateChatMessages(activeChat.id, updatedMessages, activeChat.title);
    }

    if (firstError) {
      onNotify(firstError, 'error');
    }
  };

  const handleSendChat = async (
    promptOverride?: string,
    imageModeOverride?: ImageGenerationMode
  ) => {
    const text = (promptOverride ?? chatInput).trim();
    if (!text || chatBusy) return;

    let chat = activeChat;
    if (!chat) {
      const createdId = await onCreateChat(text.slice(0, 60));
      setSelectedChatId(createdId);
      chat = {
        id: createdId,
        ownerId: '',
        title: text.slice(0, 60),
        includeWorkspaceContext: true,
        messages: [],
      };
    }

    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: text,
      createdAtIso: new Date().toISOString(),
    };
    const nextWithUser = [...chat.messages, userMsg];
    const nextTitle = chat.messages.length === 0 ? text.slice(0, 70) : chat.title;

    setChatInput('');
    setChatBusy(true);
    setChatStreamingText('');
    setChatStreamingProposedActions([]);
    setChatStatus('');
    const controller = new AbortController();
    chatAbortRef.current = controller;

    let collectedActions: ProposedWorkspaceAction[] = [];

    try {
      await onUpdateChatMessages(chat.id, nextWithUser, nextTitle);
      const reply = await streamGeminiChat(
        {
          history: chat.messages.map((m) => ({ role: m.role, content: m.content })),
          message: text,
          workspaceContext: chat.includeWorkspaceContext ? workspaceContextSnapshot : undefined,
          workspaceDigest: chat.includeWorkspaceContext ? workspaceDigest : undefined,
          imageMode: imageModeOverride ?? chatImageMode,
        },
        (acc) => {
          setChatStatus('');
          setChatStreamingText(acc);
        },
        controller.signal,
        (status) => setChatStatus(status),
        (incoming) => {
          const merged = [...collectedActions];
          for (const act of incoming) {
            if (!merged.some((existing) => existing.id === act.id)) {
              merged.push(act);
            }
          }
          collectedActions = merged;
          setChatStreamingProposedActions(merged);
        }
      );

      const assistantMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'assistant',
        content: reply || 'No response generated.',
        createdAtIso: new Date().toISOString(),
        ...(collectedActions.length > 0 ? { proposedActions: collectedActions } : {}),
      };
      await onUpdateChatMessages(chat.id, [...nextWithUser, assistantMsg], nextTitle);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onNotify(err instanceof Error ? err.message : 'Gemini chat failed', 'error');
      }
    } finally {
      chatAbortRef.current = null;
      setChatStreamingText('');
      setChatStreamingProposedActions([]);
      setChatStatus('');
      setChatBusy(false);
    }
  };

  const renderStudioDrawerBody = () => {
    if (!activeNotebook) return null;
    return (
      <>
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-0.5">
            <h3 className="font-editorial text-lg font-medium text-[#1E221F]">
              Notebook Studio
            </h3>
            <p className="text-xs text-[#5E635C]">
              Synthesize enabled sources into structured study outputs
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStudioDrawerOpen(false)}
            aria-label="Close Studio drawer"
            className="p-1.5 rounded-lg text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 shrink-0">
          {(
            [
              { id: 'study-guide', label: 'Generate Study Guide & Equations', icon: Sparkles },
              { id: 'briefing-outline', label: 'Generate Essay / Briefing Outline', icon: Sparkles },
              { id: 'flashcards', label: 'Generate Active-Recall Flashcards', icon: Sparkles },
              { id: 'visual-diagram', label: 'Generate Visual Concept Diagram', icon: ImageIcon },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                disabled={!activeNotebook || Boolean(studioGenerating)}
                onClick={() => void handleRunStudioGenerator(btn.id)}
                className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
              >
                <span className="flex items-center gap-2">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      btn.id === 'visual-diagram' ? 'text-[#A84B2F]' : 'text-[#2D4A3E]'
                    }`}
                  />
                  <span>{btn.label}</span>
                </span>
                {studioGenerating === btn.id && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
              </button>
            );
          })}
        </div>

        {/* Generated Artifacts */}
        {activeNotebook.artifacts.length > 0 ? (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pt-3 border-t border-[#EFEAE0] pr-1">
            {activeNotebook.artifacts.map((art) => {
              const isExporting = exportingDeckArtifactId === art.id;
              const wasExported = exportedDeckArtifactIds.includes(art.id);
              return (
                <div
                  key={art.id}
                  className="p-4 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1E221F] break-words">
                        {art.title}
                      </p>
                      <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                        {art.kind} · {art.createdAtIso.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {art.content && (
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveArtifactAsNote(
                              art.title,
                              art.content || '',
                              art.kind === 'briefing-outline' ? 'Essays & Drafts' : 'Course Notes',
                              activeNotebook.linkedCourseId
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2D4A3E] hover:underline whitespace-nowrap"
                        >
                          <FilePlus2 className="w-3 h-3" />
                          Save Note
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteNotebookArtifact(art.id)}
                        aria-label="Delete artifact"
                        title="Delete artifact"
                        className="p-1 rounded text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#EFEAE0] transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {art.kind === 'flashcards' && art.flashcards ? (
                    <div className="space-y-3">
                      <FlashcardStage3D cards={art.flashcards} />
                      {onExportFlashcardsToStudyDeck && art.flashcards.length > 0 && (
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExportArtifactToStudyDeck(art)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-[background-color,transform] active:scale-[0.96] disabled:opacity-50 bg-[#E5EFE9] text-[#2D4A3E] hover:bg-[#D5E6DC] border-[#2D4A3E]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
                        >
                          {isExporting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : wasExported ? (
                            <Check className="w-3.5 h-3.5 text-[#2E6F40]" />
                          ) : (
                            <BookOpen className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {wasExported
                              ? 'Pushed to Study Deck (SM-2)'
                              : 'Push to Study Deck (SM-2)'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="max-h-96 overflow-y-auto pr-1">
                      <RichMarkdown
                        className="text-xs text-[#1E221F]"
                        onCitationClick={(title) =>
                          setCitationPreview({
                            title,
                            claimContext: extractClaimContext(art.content || '', title),
                          })
                        }
                      >
                        {art.content || ''}
                      </RichMarkdown>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-center py-8 border-t border-[#EFEAE0]">
            <p className="text-xs text-[#5E635C] max-w-[26ch]">
              Generate a study guide, outline, flashcards, or visual diagram from your enabled sources.
            </p>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Gemini Grounded Study Notebooks &amp; Companion Chat</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">ज्ञान</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">
            Notebook &amp; Chat
          </h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
          <button
            type="button"
            onClick={() => setStudioMode('notebook')}
            className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              studioMode === 'notebook' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            {studioMode === 'notebook' && (
              <motion.span
                layoutId="studio-mode-pill"
                transition={ARANYA_SPRING}
                className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
              />
            )}
            <BookOpen className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Research Notebooks</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('chat')}
            className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              studioMode === 'chat' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            {studioMode === 'chat' && (
              <motion.span
                layoutId="studio-mode-pill"
                transition={ARANYA_SPRING}
                className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
              />
            )}
            <MessageSquare className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Workspace Chat</span>
          </button>
        </div>
      </div>

      {/* MODE 1: GEMINI GROUNDED RESEARCH NOTEBOOKS */}
      {studioMode === 'notebook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch min-h-[72vh]">
          {/* Left Rail: Notebooks & Sources */}
          <aside className="lg:col-span-3 space-y-4">
            {/* Notebook Selector */}
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-[#5E635C]">Your Notebooks</p>
              <form onSubmit={handleCreateNotebookSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  value={newNotebookTitle}
                  onChange={(e) => setNewNotebookTitle(e.target.value)}
                  placeholder="New notebook..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                />
                <button
                  type="submit"
                  disabled={!newNotebookTitle.trim()}
                  className="p-1.5 text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg disabled:opacity-45"
                  aria-label="Create notebook"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>

              <div className="space-y-1 max-h-52 overflow-y-auto">
                {notebooks.map((nb) => {
                  const selected = activeNotebook?.id === nb.id;
                  const isEditing = editingNotebookId === nb.id;
                  return (
                    <div
                      key={nb.id}
                      className={`group/nb flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        selected
                          ? 'bg-[#E5EFE9] text-[#1E221F] font-medium'
                          : 'hover:bg-[#F7F4EC] text-[#5E635C]'
                      }`}
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleCommitNotebookRename(nb.id);
                          }}
                          className="flex items-center gap-1 flex-1 min-w-0"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingNotebookTitle}
                            onChange={(e) => setEditingNotebookTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setEditingNotebookId(null);
                              }
                            }}
                            aria-label="Notebook title"
                            className="flex-1 min-w-0 px-1.5 py-0.5 text-xs bg-[#FFFDF9] border border-[#2D4A3E] rounded focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save notebook name"
                            className="p-0.5 text-[#2D4A3E] hover:text-[#223A30]"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNotebookId(null)}
                            aria-label="Cancel rename"
                            className="p-0.5 text-[#5E635C] hover:text-[#1E221F]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectNotebookId(nb.id)}
                            className="truncate text-left flex-1"
                          >
                            {nb.title}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {onRenameNotebook && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNotebookId(nb.id);
                                  setEditingNotebookTitle(nb.title);
                                }}
                                aria-label="Rename notebook"
                                title="Rename notebook"
                                className="opacity-0 group-hover/nb:opacity-100 focus:opacity-100 p-0.5 text-[#5E635C] hover:text-[#2D4A3E] transition-opacity"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onDeleteNotebook(nb.id)}
                              aria-label="Delete notebook"
                              className="p-0.5 text-[#5E635C] hover:text-[#B03A3A]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                {notebooks.length === 0 && (
                  <p className="text-xs text-[#5E635C] py-2">
                    Create a notebook above for any course, research paper, or essay.
                  </p>
                )}
              </div>
            </div>

            {/* Active Notebook Sources */}
            {activeNotebook && (
              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#5E635C] tabular-nums-mono">
                    Sources ({activeNotebook.sources.filter((s) => s.enabled).length}/
                    {activeNotebook.sources.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddSource((s) => !s)}
                    className="text-xs font-medium text-[#2D4A3E] hover:underline"
                  >
                    + Add Source
                  </button>
                </div>

                {showAddSource && (
                  <div className="p-3 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg space-y-3">
                    {/* Direct File Drop / Picker */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium text-[#5E635C]">
                        Upload Document (.pdf, .docx, .md, .txt)
                      </p>
                      <input
                        ref={sourceFileInputRef}
                        type="file"
                        multiple
                        accept=".pdf,.docx,.md,.txt,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            void handleSourceFilesUpload(e.target.files);
                          }
                        }}
                        className="sr-only"
                      />
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => sourceFileInputRef.current?.click()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            sourceFileInputRef.current?.click();
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingSourceFile(true);
                        }}
                        onDragLeave={() => setIsDraggingSourceFile(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingSourceFile(false);
                          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                            void handleSourceFilesUpload(e.dataTransfer.files);
                          }
                        }}
                        className={`flex flex-col items-center justify-center gap-1.5 px-3 py-3 rounded-lg border border-dashed text-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E] ${
                          isDraggingSourceFile
                            ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                            : 'bg-[#FFFDF9] border-[#C5BDB0] hover:border-[#2D4A3E] text-[#5E635C]'
                        }`}
                      >
                        {uploadingSourceFile ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#2D4A3E]" />
                        ) : (
                          <Upload className="w-4 h-4 text-[#2D4A3E]" />
                        )}
                        <span className="text-[11px] font-medium text-[#1E221F]">
                          {uploadingSourceFile
                            ? 'Extracting document text...'
                            : 'Drop files here or click to browse'}
                        </span>
                        <span className="text-[10px] text-[#5E635C]">
                          PDF, DOCX, Markdown, or Text
                        </span>
                      </div>

                      {activeNotebook.linkedCourseId && (
                        <label className="flex items-center gap-2 text-[11px] text-[#1E221F] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={saveDroppedToCourseNotes}
                            onChange={(e) => setSaveDroppedToCourseNotes(e.target.checked)}
                            className="rounded border-[#C5BDB0] text-[#2D4A3E] focus:ring-[#2D4A3E]"
                          />
                          <span>Also save to Course Notes</span>
                        </label>
                      )}
                    </div>

                    {notes.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-[#E2DBD0]">
                        <p className="text-[11px] font-medium text-[#5E635C]">From Notes</p>
                        <div className="max-h-24 overflow-y-auto space-y-1">
                          {notes.slice(0, 8).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => void handleAttachExistingNote(n)}
                              className="w-full text-left text-xs text-[#1E221F] hover:text-[#2D4A3E] truncate py-0.5"
                            >
                              + {n.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {courses.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-[#5E635C]">From Courses</p>
                        <div className="max-h-20 overflow-y-auto space-y-1">
                          {courses.slice(0, 6).map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void handleAttachCourse(c)}
                              className="w-full text-left text-xs text-[#1E221F] hover:text-[#2D4A3E] truncate py-0.5"
                            >
                              + {c.code ? `${c.code} · ` : ''}{c.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {lifeLessons.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-[#5E635C]">From Life Lessons</p>
                        <div className="max-h-20 overflow-y-auto space-y-1">
                          {lifeLessons.slice(0, 5).map((l) => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => void handleAttachLesson(l)}
                              className="w-full text-left text-xs text-[#1E221F] hover:text-[#2D4A3E] truncate py-0.5"
                            >
                              + {l.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {googleConnected && (
                      <div className="space-y-1.5 pt-1 border-t border-[#E2DBD0]">
                        <div className="flex items-center justify-between">
                          <p className="text-[11px] font-medium text-[#5E635C] flex items-center gap-1">
                            <HardDrive className="w-3 h-3" />
                            From Google Drive
                          </p>
                          {nbDriveResults !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                setNbDriveQuery('');
                                setNbDriveResults(null);
                              }}
                              className="text-[10px] text-[#2D4A3E] hover:underline"
                            >
                              Recent
                            </button>
                          )}
                        </div>
                        <form onSubmit={(e) => void handleSearchNbDrive(e)} className="flex gap-1">
                          <input
                            type="text"
                            value={nbDriveQuery}
                            onChange={(e) => setNbDriveQuery(e.target.value)}
                            placeholder="Search Drive..."
                            className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#FFFDF9] border border-[#E2DBD0] rounded focus:outline-none focus:border-[#2D4A3E]"
                          />
                          <button
                            type="submit"
                            disabled={searchingNbDrive}
                            className="px-2 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] rounded disabled:opacity-50"
                          >
                            {searchingNbDrive ? '...' : 'Go'}
                          </button>
                        </form>
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {(nbDriveResults ?? driveFiles).slice(0, 15).map((df) => (
                            <button
                              key={df.id}
                              type="button"
                              disabled={importingDriveSrcId === df.id}
                              onClick={() => void handleImportDriveSource(df)}
                              className="w-full text-left text-xs text-[#1E221F] hover:text-[#2D4A3E] truncate py-0.5 flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {importingDriveSrcId === df.id ? (
                                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                              ) : (
                                <Download className="w-3 h-3 shrink-0 text-[#A84B2F]" />
                              )}
                              <span className="truncate">{df.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <form
                      onSubmit={handleAddCustomSource}
                      className="space-y-2 pt-2 border-t border-[#E2DBD0]"
                    >
                      <p className="text-[11px] font-medium text-[#5E635C]">Paste Reading / Excerpt</p>
                      <input
                        type="text"
                        required
                        value={customSourceTitle}
                        onChange={(e) => setCustomSourceTitle(e.target.value)}
                        placeholder="Source title..."
                        className="w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-md"
                      />
                      <textarea
                        rows={3}
                        required
                        value={customSourceText}
                        onChange={(e) => setCustomSourceText(e.target.value)}
                        placeholder="Paste lecture transcript, paper excerpt, or reading..."
                        className="w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-md"
                      />
                      <button
                        type="submit"
                        className="w-full py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] rounded-md"
                      >
                        Add Reading Source
                      </button>
                    </form>
                  </div>
                )}

                <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-0.5">
                  {activeNotebook.sources.map((src) => {
                    const isCourseSyncedNote =
                      Boolean(activeNotebook.linkedCourseId) &&
                      src.kind === 'note' &&
                      Boolean(
                        src.refId &&
                          notes.some(
                            (n) =>
                              n.id === src.refId &&
                              n.linkedCourseId === activeNotebook.linkedCourseId
                          )
                      );
                    return (
                      <div
                        key={src.id}
                        className="flex items-start justify-between gap-2 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleSource(src.id)}
                          className="flex items-start gap-2 text-left min-w-0 flex-1"
                        >
                          <span
                            className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              src.enabled
                                ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                                : 'border-[#C5BDB0]'
                            }`}
                          >
                            {src.enabled && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[#1E221F] truncate">{src.title}</span>
                            <span className="text-[11px] text-[#5E635C]">
                              {isCourseSyncedNote ? 'course note · auto-synced' : src.kind}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveSource(src.id)}
                          title={
                            isCourseSyncedNote
                              ? 'Unlink note from course & remove from sources'
                              : 'Remove source'
                          }
                          aria-label="Remove source"
                          className="text-[#5E635C] hover:text-[#B03A3A]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                  {activeNotebook.sources.length === 0 && (
                    <p className="text-xs text-[#5E635C]">
                      Attach notes, courses, uploaded files, or pasted readings to ground Gemini&apos;s answers strictly in your materials.
                    </p>
                  )}
                </div>
              </div>
            )}
          </aside>

          {/* Right 9 Columns: Wide Grounded Reading & Q&A Canvas + Collapsible Studio Drawer */}
          <div className="lg:col-span-9 flex gap-5 min-h-[72vh]">
            <section className="flex-1 min-w-0 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 flex flex-col min-h-[72vh] lg:h-[calc(100vh-12rem)]">
              {!activeNotebook ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3">
                  <Layers className="w-6 h-6 text-[#5E635C]" />
                  <h2 className="font-editorial text-xl font-medium">Grounded Research Notebooks</h2>
                  <p className="text-sm text-[#5E635C] max-w-sm">
                    Create a notebook on the left, attach your notes or readings, and interrogate them with inline citations, study guides, and active-recall flashcards.
                  </p>
                </div>
              ) : (
                <>
                  <div className="pb-4 border-b border-[#EFEAE0] flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-editorial text-xl font-medium text-[#1E221F] truncate">
                          {activeNotebook.title}
                        </h2>
                        {activeNotebookCourse && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] text-[11px] font-medium">
                            Auto-syncs {activeNotebookCourse.code || activeNotebookCourse.title} Notes
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5E635C]">
                        Answers are grounded strictly in your{' '}
                        <span className="tabular-nums-mono">
                          {activeNotebook.sources.filter((s) => s.enabled).length}
                        </span>{' '}
                        enabled sources
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {googleConnected && (
                        <button
                          type="button"
                          disabled={syncingDriveNb}
                          onClick={() => void handleSyncNotebookToDrive()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                          title="Sync compiled sources as a Google Doc in 'Aranya Notebooks' for Gemini Notebook / NotebookLM"
                        >
                          {syncingDriveNb ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CloudUpload className="w-3.5 h-3.5" />
                          )}
                          Sync to Drive
                        </button>
                      )}
                      {syncedDriveUrl && (
                        <a
                          href={syncedDriveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#A84B2F] hover:underline whitespace-nowrap"
                        >
                          Open Doc
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setStudioDrawerOpen((open) => !open)}
                        aria-expanded={studioDrawerOpen}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E] ${
                          studioDrawerOpen
                            ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                            : 'bg-[#F7F4EC] text-[#1E221F] border-[#E2DBD0] hover:border-[#2D4A3E]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Studio</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none tabular-nums-mono ${
                            studioDrawerOpen
                              ? 'bg-[#FFFDF9]/20 text-[#FFFDF9]'
                              : 'bg-[#EFEAE0] text-[#5E635C]'
                          }`}
                        >
                          {activeNotebook.artifacts.length}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div
                    ref={nbScrollRef}
                    className="flex-1 min-h-0 overflow-y-auto py-5 space-y-5 pr-1"
                  >
                    {activeNotebook.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`group text-sm ${
                          m.role === 'user'
                            ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 ml-8 sm:ml-14'
                            : 'max-w-[76ch] pr-2'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <p className="text-[11px] font-medium text-[#5E635C]">
                            {m.role === 'user' ? 'You' : 'Aranya Notebook · Gemini'}
                          </p>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            {m.role === 'assistant' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(m.id, m.content)}
                                  title="Copy response"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md transition-colors"
                                >
                                  {copiedMsgId === m.id ? (
                                    <Check className="w-3 h-3 text-[#2D4A3E]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  {copiedMsgId === m.id ? 'Copied' : 'Copy'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onSaveArtifactAsNote(
                                      activeNotebook.title,
                                      m.content,
                                      'Course Notes',
                                      activeNotebook.linkedCourseId
                                    )
                                  }
                                  title="Save as Note"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#E5EFE9] rounded-md transition-colors"
                                >
                                  <FilePlus2 className="w-3 h-3" />
                                  Save Note
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteNotebookMessage(m.id)}
                              aria-label="Delete message"
                              title="Delete message"
                              className="inline-flex items-center gap-1 p-1 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#F6E9E4] rounded-md transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {m.role === 'user' ? (
                          <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                        ) : (
                          <RichMarkdown
                            onCitationClick={(title) =>
                              setCitationPreview({
                                title,
                                claimContext: extractClaimContext(m.content, title),
                              })
                            }
                          >
                            {m.content}
                          </RichMarkdown>
                        )}
                      </div>
                    ))}

                    {(nbStreamingText || (nbBusy && nbStatus)) && (
                      <div className="text-sm max-w-[76ch] pr-2 space-y-2">
                        <p className="text-[11px] font-medium text-[#2D4A3E] flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          {nbStatus || 'Synthesizing from sources...'}
                        </p>
                        {nbStreamingText && (
                          <RichMarkdown
                            onCitationClick={(title) =>
                              setCitationPreview({
                                title,
                                claimContext: extractClaimContext(nbStreamingText, title),
                              })
                            }
                          >
                            {nbStreamingText}
                          </RichMarkdown>
                        )}
                      </div>
                    )}

                    {activeNotebook.messages.length === 0 && !nbStreamingText && !nbBusy && (
                      <div className="py-12 text-center space-y-2">
                        <p className="text-sm text-[#5E635C] max-w-md mx-auto">
                          Ask a question across your selected sources—equations render in LaTeX, citations open inline previews, and Gemini can generate diagrams inside your prompt.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#EFEAE0] space-y-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={nbBusy}
                        onClick={() => setNbImageMode((prev) => nextImageMode(prev))}
                        title={IMAGE_MODE_META[nbImageMode].title}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border rounded-full transition-colors disabled:opacity-50 ${IMAGE_MODE_META[nbImageMode].className}`}
                      >
                        <ImageIcon className="w-3 h-3" />
                        {IMAGE_MODE_META[nbImageMode].label}
                      </button>
                      <span className="text-[11px] text-[#5E635C]">
                        Click any [Source: ...] pill to inspect the cited excerpt
                      </span>
                    </div>
                    <form onSubmit={handleAskNotebook} className="flex gap-2">
                      <input
                        type="text"
                        value={nbQuestion}
                        onChange={(e) => setNbQuestion(e.target.value)}
                        placeholder="Ask across sources, derive equations, or request a diagram/image..."
                        disabled={nbBusy}
                        className="flex-1 px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl focus:outline-none focus:border-[#2D4A3E] focus:ring-2 focus:ring-[#2D4A3E]/15 transition-[border-color,box-shadow]"
                      />
                      {nbBusy ? (
                        <button
                          type="button"
                          onClick={() => nbAbortRef.current?.abort()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] rounded-xl whitespace-nowrap"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          Stop
                        </button>
                      ) : (
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="submit"
                          disabled={!nbQuestion.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Ask
                        </motion.button>
                      )}
                    </form>
                  </div>
                </>
              )}
            </section>

            {/* Desktop Docked Studio Drawer */}
            <AnimatePresence initial={false}>
              {studioDrawerOpen && activeNotebook && (
                <motion.aside
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  transition={{ duration: 0.22, ease: ARANYA_EASE }}
                  aria-label="Notebook Studio"
                  className="hidden lg:flex flex-col w-[360px] xl:w-[400px] shrink-0 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-4 min-h-[72vh] lg:h-[calc(100vh-12rem)] overflow-hidden"
                >
                  {renderStudioDrawerBody()}
                </motion.aside>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile Slide-Over Studio Drawer */}
          <AnimatePresence>
            {studioDrawerOpen && activeNotebook && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setStudioDrawerOpen(false);
                }}
                role="dialog"
                aria-modal="true"
                aria-label="Notebook Studio Drawer"
                className="fixed inset-0 z-40 lg:hidden flex justify-end bg-[#1E221F]/35 backdrop-blur-[1px]"
              >
                <motion.aside
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={ARANYA_SPRING}
                  className="w-full max-w-md h-full bg-[#FFFDF9] border-l border-[#E2DBD0] p-5 flex flex-col space-y-4 shadow-2xl overflow-hidden"
                >
                  {renderStudioDrawerBody()}
                </motion.aside>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* MODE 2: ARANYA WORKSPACE CHAT */}
      {studioMode === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch min-h-[72vh]">
          {/* Left Threads List */}
          <aside className="lg:col-span-3 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-4 flex flex-col space-y-3 min-h-[320px] lg:h-[calc(100vh-12rem)]">
            <div className="flex items-center justify-between shrink-0">
              <p className="text-xs font-semibold text-[#5E635C]">Conversations</p>
              <button
                type="button"
                onClick={async () => {
                  const id = await onCreateChat('New Aranya Thread');
                  setSelectedChatId(id);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2D4A3E] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> New
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
              {aiChats.map((c) => {
                const selected = activeChat?.id === c.id;
                const isEditing = editingChatId === c.id;
                return (
                  <div
                    key={c.id}
                    className={`group/chat flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                      selected
                        ? 'bg-[#E5EFE9] text-[#1E221F] font-medium'
                        : 'hover:bg-[#F7F4EC] text-[#5E635C]'
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleCommitChatRename(c.id);
                        }}
                        className="flex items-center gap-1 flex-1 min-w-0"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editingChatTitle}
                          onChange={(e) => setEditingChatTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setEditingChatId(null);
                            }
                          }}
                          aria-label="Thread title"
                          className="flex-1 min-w-0 px-1.5 py-0.5 text-xs bg-[#FFFDF9] border border-[#2D4A3E] rounded focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save thread name"
                          className="p-0.5 text-[#2D4A3E] hover:text-[#223A30]"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingChatId(null)}
                          aria-label="Cancel rename"
                          className="p-0.5 text-[#5E635C] hover:text-[#1E221F]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedChatId(c.id)}
                          className="truncate text-left flex-1"
                        >
                          {c.title}
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {onRenameChat && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChatId(c.id);
                                setEditingChatTitle(c.title);
                              }}
                              aria-label="Rename thread"
                              title="Rename thread"
                              className="opacity-0 group-hover/chat:opacity-100 focus:opacity-100 p-0.5 text-[#5E635C] hover:text-[#2D4A3E] transition-opacity"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteChat(c.id)}
                            aria-label="Delete thread"
                            className="p-0.5 text-[#5E635C] hover:text-[#B03A3A]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
              {aiChats.length === 0 && (
                <p className="text-xs text-[#5E635C] py-2">Start a thread below to ask Gemini anything.</p>
              )}
            </div>
          </aside>

          {/* Main Chat Thread */}
          <section className="lg:col-span-9 bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 flex flex-col min-h-[72vh] lg:h-[calc(100vh-12rem)] relative shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFEAE0] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2D4A3E] ring-4 ring-[#E5EFE9] shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-editorial text-xl font-medium truncate">
                    {activeChat?.title || 'Aranya Companion Chat'}
                  </h2>
                  <p className="text-xs text-[#5E635C]">
                    Powered by Gemini · Workspace search &amp; action proposals
                  </p>
                </div>
              </div>

              {activeChat && (
                <button
                  type="button"
                  onClick={() =>
                    void onToggleChatContext(activeChat.id, !activeChat.includeWorkspaceContext)
                  }
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    activeChat.includeWorkspaceContext
                      ? 'bg-[#E5EFE9] border-[#2D4A3E]/30 text-[#2D4A3E]'
                      : 'bg-[#F7F4EC] border-[#E2DBD0] text-[#5E635C]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      activeChat.includeWorkspaceContext ? 'bg-[#2D4A3E]' : 'bg-[#C5BDB0]'
                    }`}
                  />
                  <span className="tabular-nums-mono">
                    {activeChat.includeWorkspaceContext
                      ? `Live Context (${tasks.filter((t) => t.status === 'todo').length} tasks · ${goals.filter((g) => g.status === 'active').length} goals)`
                      : 'Workspace Context Off'}
                  </span>
                </button>
              )}
            </div>

            <div
              ref={chatScrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
                setShowScrollBottom(dist > 140);
              }}
              className="flex-1 min-h-0 overflow-y-auto py-5 space-y-5 pr-1 scroll-smooth"
            >
              <AnimatePresence initial={false}>
                {(activeChat?.messages || []).map((m) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: ARANYA_EASE }}
                    className={`group text-sm ${
                      m.role === 'user'
                        ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-2xl rounded-tr-sm p-4 ml-10 sm:ml-20 shadow-2xs'
                        : 'aranya-prose max-w-[76ch] bg-[#FFFDF9] border border-[#EFEAE0] rounded-2xl rounded-tl-sm p-4 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-[11px] font-medium text-[#5E635C]">
                        {m.role === 'user' ? 'You' : 'Aranya · Gemini'}
                      </p>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        {m.role === 'assistant' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(m.id, m.content)}
                              title="Copy response"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md transition-colors"
                            >
                              {copiedMsgId === m.id ? (
                                <Check className="w-3 h-3 text-[#2D4A3E]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedMsgId === m.id ? 'Copied' : 'Copy'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onSaveArtifactAsNote(
                                  activeChat?.title || 'Chat Synthesis',
                                  m.content,
                                  'Essays & Drafts'
                                )
                              }
                              title="Save as Note"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#E5EFE9] rounded-md transition-colors"
                            >
                              <FilePlus2 className="w-3 h-3" />
                              Save Note
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteChatMessage(m.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="inline-flex items-center gap-1 p-1 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#F6E9E4] rounded-md transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {m.role === 'user' ? (
                      <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <>
                        <RichMarkdown>{m.content}</RichMarkdown>
                        {m.proposedActions && m.proposedActions.length > 0 && (
                          <ChatActionProposalCard
                            actions={m.proposedActions}
                            onApplyAction={(action) => handleApplyMessageAction(m.id, action)}
                            onApplyAll={(actions) => handleApplyAllMessageActions(m.id, actions)}
                          />
                        )}
                      </>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>

              {(chatStreamingText ||
                chatStreamingProposedActions.length > 0 ||
                (chatBusy && chatStatus)) && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-sm max-w-[76ch] bg-[#FFFDF9] border border-[#2D4A3E]/25 rounded-2xl rounded-tl-sm p-4 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#2D4A3E] animate-bindu-breathe" />
                    <p className="text-[11px] font-medium text-[#2D4A3E]">
                      {chatStatus || 'Aranya · Synthesizing...'}
                    </p>
                  </div>
                  {chatStreamingText && <RichMarkdown>{chatStreamingText}</RichMarkdown>}
                  {chatStreamingProposedActions.length > 0 && (
                    <ChatActionProposalCard
                      actions={chatStreamingProposedActions}
                      onApplyAction={async () => {}}
                      disabled
                    />
                  )}
                </motion.div>
              )}

              {(activeChat?.messages.length ?? 0) === 0 && !chatStreamingText && (
                <div className="py-8 space-y-4">
                  <p className="text-sm text-[#5E635C]">
                    Ask Aranya to search your notes &amp; projects, design deep-work focus blocks, propose tasks, or reconcile competing deadlines.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      'Help me design two 90-minute Ekagrata blocks around my open tasks and deadlines today.',
                      'Review my quarterly objectives and tell me where my effort rhythm is lagging.',
                      'Help me apply Neti Neti to trim my backlog down to the 3 highest-leverage actions.',
                      'Outline a concise weekly synthesis from my current courses and goals.',
                    ].map((starter) => (
                      <motion.button
                        key={starter}
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => void handleSendChat(starter)}
                        className="text-left p-3.5 text-xs text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-xl transition-colors"
                      >
                        {starter}
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <AnimatePresence>
              {showScrollBottom && (
                <motion.button
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  type="button"
                  onClick={() => {
                    if (chatScrollRef.current) {
                      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
                    }
                  }}
                  className="self-center mb-2 inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium bg-[#1E221F] text-[#FFFDF9] rounded-full shadow-md"
                >
                  <ArrowDown className="w-3 h-3" />
                  Jump to latest
                </motion.button>
              )}
            </AnimatePresence>

            {/* Interactive Modern Chat Bar */}
            <div className="pt-3 border-t border-[#EFEAE0] space-y-2.5 shrink-0">
              {/* Quick-action chips & Visual mode control */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    {
                      label: '/plan-blocks',
                      prompt:
                        'Design my Ekagrata focus blocks for today based on my open tasks and deadlines.',
                      mode: undefined,
                    },
                    {
                      label: '/neti-neti',
                      prompt:
                        'Apply Neti Neti: which 3 tasks matter most right now, and what should I defer?',
                      mode: undefined,
                    },
                    {
                      label: '/study-sprint',
                      prompt:
                        'Turn my active course modules into a 45-minute active-recall study sprint.',
                      mode: undefined,
                    },
                    {
                      label: '/visualize',
                      prompt:
                        chatInput.trim() ||
                        'Create a clear visual diagram illustrating my primary current study or project focus.',
                      mode: 'always' as ImageGenerationMode,
                    },
                  ].map((chip) => (
                    <motion.button
                      key={chip.label}
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={chatBusy}
                      onClick={() => void handleSendChat(chip.prompt, chip.mode)}
                      className="px-2.5 py-1 text-[11px] font-mono text-[#5E635C] hover:text-[#2D4A3E] bg-[#F7F4EC] hover:bg-[#E5EFE9] border border-[#E2DBD0] hover:border-[#2D4A3E]/40 rounded-full transition-colors disabled:opacity-50"
                    >
                      {chip.label}
                    </motion.button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={chatBusy}
                  onClick={() => setChatImageMode((prev) => nextImageMode(prev))}
                  title={IMAGE_MODE_META[chatImageMode].title}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border rounded-full transition-colors disabled:opacity-50 ${IMAGE_MODE_META[chatImageMode].className}`}
                >
                  <ImageIcon className="w-3 h-3" />
                  {IMAGE_MODE_META[chatImageMode].label}
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendChat();
                }}
                className="flex items-end gap-2 bg-[#F7F4EC] border border-[#E2DBD0] focus-within:border-[#2D4A3E] focus-within:ring-2 focus-within:ring-[#2D4A3E]/15 rounded-2xl p-2 transition-[border-color,box-shadow]"
              >
                <textarea
                  ref={chatTextareaRef}
                  rows={1}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendChat();
                    }
                  }}
                  placeholder="Ask Aranya Companion... (Enter to send, Shift+Enter for newline)"
                  disabled={chatBusy}
                  className="flex-1 px-2.5 py-2 text-sm bg-transparent resize-none focus:outline-none max-h-40 leading-relaxed"
                />
                {chatBusy ? (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => chatAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] rounded-xl whitespace-nowrap shrink-0"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop
                  </motion.button>
                ) : (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="submit"
                    disabled={!chatInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-45 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </motion.button>
                )}
              </form>
            </div>
          </section>
        </div>
      )}

      {/* Citation Preview Modal */}
      <NotebookCitationPreviewModal
        citedTitle={citationPreview?.title ?? null}
        claimContext={citationPreview?.claimContext}
        sources={activeNotebook?.sources || []}
        onClose={() => setCitationPreview(null)}
        onOpenNote={onOpenNoteFromCitation}
      />
    </div>
  );
}
