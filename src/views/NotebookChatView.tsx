import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  CloudUpload,
  Copy,
  Download,
  FilePlus2,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AiChatThread,
  ChatMessage,
  CourseItem,
  DriveFileItem,
  ExternalTriageItem,
  GoalItem,
  ImageGenerationMode,
  LifeLesson,
  NoteCollection,
  NoteItem,
  NotebookArtifact,
  NotebookItem,
  NotebookSource,
  TaskItem,
} from '../types/aranya';
import { makeSafeId } from '../lib/firestore';
import {
  exportDriveDocContent,
  generateNotebookStudioArtifact,
  searchDriveFiles,
  streamGeminiChat,
  streamNotebookQuery,
  syncNotebookDocToDrive,
} from '../lib/api';
import { ARANYA_EASE, ARANYA_SPRING } from '../components/MotionPrimitives';
import { RichMarkdown } from '../components/RichMarkdown';
import { SutraSynthesisLoom } from '../components/dynamics/SutraSynthesisLoom';
import { FlashcardStage3D } from '../components/dynamics/FlashcardStage3D';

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

interface NotebookChatViewProps {
  showDevanagari: boolean;
  notebooks: NotebookItem[];
  aiChats: AiChatThread[];
  notes: NoteItem[];
  courses: CourseItem[];
  lifeLessons: LifeLesson[];
  goals: GoalItem[];
  tasks: TaskItem[];
  sankalpaIds: string[];
  externalTriage: ExternalTriageItem[];
  driveFiles: DriveFileItem[];
  googleConnected: boolean;
  selectedNotebookId: string | null;
  onSelectNotebookId: (id: string | null) => void;
  onCreateNotebook: (title: string) => Promise<string>;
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
  ) => Promise<void>;
  onCreateTaskFromChat?: (title: string) => Promise<void>;
  onCreateChat: (title?: string) => Promise<string>;
  onUpdateChatMessages: (chatId: string, messages: ChatMessage[], title?: string) => Promise<void>;
  onToggleChatContext: (chatId: string, include: boolean) => Promise<void>;
  onDeleteChat: (chatId: string) => Promise<void>;
  onNotify: (msg: string, tone?: 'default' | 'success' | 'error') => void;
}

export function NotebookChatView({
  showDevanagari,
  notebooks,
  aiChats,
  notes,
  courses,
  lifeLessons,
  goals,
  tasks,
  sankalpaIds,
  externalTriage,
  driveFiles,
  googleConnected,
  selectedNotebookId,
  onSelectNotebookId,
  onCreateNotebook,
  onUpdateNotebookSources,
  onDenoteNoteToCourse,
  onUnlinkNoteFromCourse,
  onUpdateNotebookMessages,
  onUpdateNotebookArtifacts,
  onDeleteNotebook,
  onSaveArtifactAsNote,
  onCreateTaskFromChat,
  onCreateChat,
  onUpdateChatMessages,
  onToggleChatContext,
  onDeleteChat,
  onNotify,
}: NotebookChatViewProps) {
  const [studioMode, setStudioMode] = useState<'notebook' | 'chat'>('notebook');

  // --- Notebook State ---
  const [newNotebookTitle, setNewNotebookTitle] = useState('');
  const [showAddSource, setShowAddSource] = useState(false);
  const [customSourceTitle, setCustomSourceTitle] = useState('');
  const [customSourceText, setCustomSourceText] = useState('');
  const [nbQuestion, setNbQuestion] = useState('');
  const [nbStreamingText, setNbStreamingText] = useState('');
  const [nbStatus, setNbStatus] = useState('');
  const [nbImageMode, setNbImageMode] = useState<ImageGenerationMode>('auto');
  const [nbBusy, setNbBusy] = useState(false);
  const [studioGenerating, setStudioGenerating] = useState<string | null>(null);
  const [syncingDriveNb, setSyncingDriveNb] = useState(false);
  const [syncedDriveUrl, setSyncedDriveUrl] = useState<string | null>(null);
  const [importingDriveSrcId, setImportingDriveSrcId] = useState<string | null>(null);
  const [nbDriveQuery, setNbDriveQuery] = useState('');
  const [nbDriveResults, setNbDriveResults] = useState<DriveFileItem[] | null>(null);
  const [searchingNbDrive, setSearchingNbDrive] = useState(false);
  const nbAbortRef = useRef<AbortController | null>(null);

  // --- Chat State ---
  const [selectedChatId, setSelectedChatId] = useState<string | null>(aiChats[0]?.id || null);
  const [chatInput, setChatInput] = useState('');
  const [chatStreamingText, setChatStreamingText] = useState('');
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

  const handleCreateNotebookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotebookTitle.trim()) return;
    const id = await onCreateNotebook(newNotebookTitle.trim());
    onSelectNotebookId(id);
    setNewNotebookTitle('');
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
        content: customSourceText.trim().slice(0, 8000),
        enabled: true,
      },
    ];
    await onUpdateNotebookSources(activeNotebook.id, next);
    setCustomSourceTitle('');
    setCustomSourceText('');
    setShowAddSource(false);
  };

  // Auto-scroll chat to bottom when messages or streaming text update
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeChat?.messages.length, chatStreamingText]);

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
          content: exported.content || '(Empty Drive doc)',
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

  // --- Aranya Companion Chat Handler ---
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
    const nextTitle =
      chat.messages.length === 0 ? text.slice(0, 70) : chat.title;

    setChatInput('');
    setChatBusy(true);
    setChatStreamingText('');
    setChatStatus('');
    const controller = new AbortController();
    chatAbortRef.current = controller;

    try {
      await onUpdateChatMessages(chat.id, nextWithUser, nextTitle);
      const reply = await streamGeminiChat(
        {
          history: chat.messages.map((m) => ({ role: m.role, content: m.content })),
          message: text,
          workspaceContext: chat.includeWorkspaceContext
            ? workspaceContextSnapshot
            : undefined,
          imageMode: imageModeOverride ?? chatImageMode,
        },
        (acc) => {
          setChatStatus('');
          setChatStreamingText(acc);
        },
        controller.signal,
        (status) => setChatStatus(status)
      );

      const assistantMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'assistant',
        content: reply || 'No response generated.',
        createdAtIso: new Date().toISOString(),
      };
      await onUpdateChatMessages(chat.id, [...nextWithUser, assistantMsg], nextTitle);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onNotify(err instanceof Error ? err.message : 'Gemini chat failed', 'error');
      }
    } finally {
      chatAbortRef.current = null;
      setChatStreamingText('');
      setChatStatus('');
      setChatBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Gemini Grounded Study Notebooks & Companion Chat</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">ज्ञान</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">
            Notebook & Chat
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

      {/* Interactive Sutra Source-Grounding Loom & Live Workspace Context Conduit */}
      <SutraSynthesisLoom
        mode={studioMode}
        showDevanagari={showDevanagari}
        notebook={activeNotebook}
        isNotebookSynthesizing={nbBusy || Boolean(studioGenerating)}
        onToggleSource={(srcId) => void handleToggleSource(srcId)}
        onSetAllSources={(next) => {
          if (activeNotebook) void onUpdateNotebookSources(activeNotebook.id, next);
        }}
        onOpenAddSource={() => setShowAddSource(true)}
        includeWorkspaceContext={activeChat?.includeWorkspaceContext ?? true}
        isChatSynthesizing={chatBusy}
        counts={{
          sankalpas: sankalpaIds.length,
          openTasks: tasks.filter((t) => t.status === 'todo').length,
          activeGoals: goals.filter((g) => g.status === 'active').length,
          courses: courses.length,
          triage: externalTriage.length,
        }}
        onToggleWorkspaceContext={
          activeChat
            ? () => void onToggleChatContext(activeChat.id, !activeChat.includeWorkspaceContext)
            : undefined
        }
        onQuickDomainPrompt={(prompt) => void handleSendChat(prompt)}
      />

      {/* MODE 1: GEMINI GROUNDED RESEARCH NOTEBOOKS */}
      {studioMode === 'notebook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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

              <div className="space-y-1 max-h-48 overflow-y-auto">
                {notebooks.map((nb) => {
                  const selected = activeNotebook?.id === nb.id;
                  return (
                    <div
                      key={nb.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        selected ? 'bg-[#E5EFE9] text-[#1E221F] font-medium' : 'hover:bg-[#F7F4EC] text-[#5E635C]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectNotebookId(nb.id)}
                        className="truncate text-left flex-1"
                      >
                        {nb.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteNotebook(nb.id)}
                        aria-label="Delete notebook"
                        className="text-[#5E635C] hover:text-[#B03A3A]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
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
                  <p className="text-xs font-semibold text-[#5E635C]">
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
                    {notes.length > 0 && (
                      <div className="space-y-1">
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

                    <form onSubmit={handleAddCustomSource} className="space-y-2 pt-2 border-t border-[#E2DBD0]">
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

                <div className="space-y-1.5 max-h-72 overflow-y-auto">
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
                      Attach notes, courses, or pasted readings to ground Gemini&apos;s answers strictly in your materials.
                    </p>
                  )}
                </div>
              </div>
            )}
          </aside>

          {/* Center: Grounded Q&A Stream */}
          <section className="lg:col-span-5 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 flex flex-col min-h-[600px]">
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
                <div className="pb-4 border-b border-[#EFEAE0] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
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

                  <div className="flex items-center gap-2">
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
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto py-5 space-y-5 max-h-[460px]">
                  {activeNotebook.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`group text-sm ${
                        m.role === 'user'
                          ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 ml-8'
                          : 'pr-2'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-[11px] font-medium text-[#5E635C]">
                          {m.role === 'user' ? 'You' : 'Aranya Notebook · Gemini'}
                        </p>
                        {m.role === 'assistant' && (
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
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
                          </div>
                        )}
                      </div>
                      {m.role === 'user' ? (
                        <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                      ) : (
                        <RichMarkdown>{m.content}</RichMarkdown>
                      )}
                    </div>
                  ))}

                  {(nbStreamingText || (nbBusy && nbStatus)) && (
                    <div className="text-sm pr-2 space-y-2">
                      <p className="text-[11px] font-medium text-[#2D4A3E] flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {nbStatus || 'Synthesizing from sources...'}
                      </p>
                      {nbStreamingText && <RichMarkdown>{nbStreamingText}</RichMarkdown>}
                    </div>
                  )}

                  {activeNotebook.messages.length === 0 && !nbStreamingText && !nbBusy && (
                    <div className="py-10 text-center space-y-2">
                      <p className="text-sm text-[#5E635C]">
                        Ask a question across your selected sources—equations render in LaTeX, and Gemini can automatically generate diagrams or illustrations right inside your prompt.
                      </p>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#EFEAE0] space-y-2">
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
                      Supports LaTeX ($...$ / $$...$$) &amp; automatic Gemini visuals
                    </span>
                  </div>
                  <form onSubmit={handleAskNotebook} className="flex gap-2">
                    <input
                      type="text"
                      value={nbQuestion}
                      onChange={(e) => setNbQuestion(e.target.value)}
                      placeholder="Ask across sources, derive equations, or request a diagram/image..."
                      disabled={nbBusy}
                      className="flex-1 px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl focus:outline-none focus:border-[#2D4A3E] focus:ring-2 focus:ring-[#2D4A3E]/15 transition-all"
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
                        whileTap={{ scale: 0.97 }}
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

          {/* Right: Studio Synthesis Generators (Study Guide, Outline, Flashcards) */}
          <aside className="lg:col-span-4 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="font-editorial text-lg font-medium">Notebook Studio</h3>
              <p className="text-xs text-[#5E635C]">
                Synthesize enabled sources into structured study outputs
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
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
                    className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          btn.id === 'visual-diagram' ? 'text-[#A84B2F]' : 'text-[#2D4A3E]'
                        }`}
                      />
                      {btn.label}
                    </span>
                    {studioGenerating === btn.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  </button>
                );
              })}
            </div>

            {/* Generated Artifacts */}
            {activeNotebook && activeNotebook.artifacts.length > 0 && (
              <div className="space-y-4 pt-3 border-t border-[#EFEAE0] max-h-[460px] overflow-y-auto">
                {activeNotebook.artifacts.map((art) => (
                  <div
                    key={art.id}
                    className="p-4 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#1E221F]">{art.title}</p>
                        <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                          {art.kind} · {art.createdAtIso.slice(0, 10)}
                        </p>
                      </div>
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
                    </div>

                    {art.kind === 'flashcards' && art.flashcards ? (
                      <FlashcardStage3D cards={art.flashcards} />
                    ) : (
                      <div className="max-h-80 overflow-y-auto">
                        <RichMarkdown className="text-xs text-[#1E221F]">
                          {art.content || ''}
                        </RichMarkdown>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* MODE 2: ARANYA WORKSPACE CHAT */}
      {studioMode === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Threads List */}
          <aside className="lg:col-span-3 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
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

            <div className="space-y-1 max-h-[520px] overflow-y-auto">
              {aiChats.map((c) => {
                const selected = activeChat?.id === c.id;
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                      selected ? 'bg-[#E5EFE9] text-[#1E221F] font-medium' : 'hover:bg-[#F7F4EC] text-[#5E635C]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedChatId(c.id)}
                      className="truncate text-left flex-1"
                    >
                      {c.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteChat(c.id)}
                      aria-label="Delete thread"
                      className="text-[#5E635C] hover:text-[#B03A3A]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              {aiChats.length === 0 && (
                <p className="text-xs text-[#5E635C] py-2">Start a thread below to ask Gemini anything.</p>
              )}
            </div>
          </aside>

          {/* Main Chat Thread */}
          <section className="lg:col-span-9 bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 flex flex-col min-h-[620px] relative shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFEAE0]">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2D4A3E] ring-4 ring-[#E5EFE9]" />
                <div>
                  <h2 className="font-editorial text-xl font-medium">
                    {activeChat?.title || 'Aranya Companion Chat'}
                  </h2>
                  <p className="text-xs text-[#5E635C]">Powered by Gemini · Persisted to cloud sync</p>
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
                  <span>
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
              className="flex-1 overflow-y-auto py-5 space-y-5 max-h-[460px] pr-1 scroll-smooth"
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
                        ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-2xl rounded-tr-sm p-4 ml-10 sm:ml-16 shadow-2xs'
                        : 'aranya-prose max-w-[72ch] bg-[#FFFDF9] border border-[#EFEAE0] rounded-2xl rounded-tl-sm p-4 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <p className="text-[11px] font-medium text-[#5E635C]">
                        {m.role === 'user' ? 'You' : 'Aranya · Gemini'}
                      </p>
                      {m.role === 'assistant' && (
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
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
                          {onCreateTaskFromChat && (
                            <button
                              type="button"
                              onClick={() => {
                                const firstLine = m.content
                                  .split('\n')
                                  .map((l) => l.replace(/^[-*#\s\d.]+/, '').trim())
                                  .find((l) => l.length > 4);
                                void onCreateTaskFromChat(
                                  (firstLine || 'Follow up on Gemini insight').slice(0, 140)
                                );
                              }}
                              title="Create Task from response"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#F6E9E4] rounded-md transition-colors"
                            >
                              <CheckSquare className="w-3 h-3" />
                              Task
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {m.role === 'user' ? (
                      <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <RichMarkdown>{m.content}</RichMarkdown>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>

              {(chatStreamingText || (chatBusy && chatStatus)) && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-sm max-w-[72ch] bg-[#FFFDF9] border border-[#2D4A3E]/25 rounded-2xl rounded-tl-sm p-4 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#2D4A3E] animate-bindu-breathe" />
                    <p className="text-[11px] font-medium text-[#2D4A3E]">
                      {chatStatus || 'Aranya · Synthesizing...'}
                    </p>
                  </div>
                  {chatStreamingText && <RichMarkdown>{chatStreamingText}</RichMarkdown>}
                </motion.div>
              )}

              {(activeChat?.messages.length ?? 0) === 0 && !chatStreamingText && (
                <div className="py-8 space-y-4">
                  <p className="text-sm text-[#5E635C]">
                    Ask Aranya to help plan your deep-work blocks, reconcile competing deadlines, break down a technical topic, or draft a reflection.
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
                        whileTap={{ scale: 0.99 }}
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
            <div className="pt-3 border-t border-[#EFEAE0] space-y-2.5">
              {/* Quick-action chips & Visual mode control */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    {
                      label: '/plan-blocks',
                      prompt: 'Design my Ekagrata focus blocks for today based on my open tasks and deadlines.',
                      mode: undefined,
                    },
                    {
                      label: '/neti-neti',
                      prompt: 'Apply Neti Neti: which 3 tasks matter most right now, and what should I defer?',
                      mode: undefined,
                    },
                    {
                      label: '/study-sprint',
                      prompt: 'Turn my active course modules into a 45-minute active-recall study sprint.',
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
                className="flex items-end gap-2 bg-[#F7F4EC] border border-[#E2DBD0] focus-within:border-[#2D4A3E] focus-within:ring-2 focus-within:ring-[#2D4A3E]/15 rounded-2xl p-2 transition-all"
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
                    whileTap={{ scale: 0.95 }}
                    type="button"
                    onClick={() => chatAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] rounded-xl whitespace-nowrap shrink-0"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop
                  </motion.button>
                ) : (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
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
    </div>
  );
}
