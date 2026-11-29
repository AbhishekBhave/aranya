import React, { useMemo, useState } from 'react';
import Markdown from 'react-markdown';
import {
  BookOpen,
  Check,
  FilePlus2,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AiChatThread,
  ChatMessage,
  CourseItem,
  ExternalTriageItem,
  GoalItem,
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
  generateNotebookStudioArtifact,
  streamGeminiChat,
  streamNotebookQuery,
} from '../lib/api';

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
  selectedNotebookId: string | null;
  onSelectNotebookId: (id: string | null) => void;
  onCreateNotebook: (title: string) => Promise<string>;
  onUpdateNotebookSources: (notebookId: string, sources: NotebookSource[]) => Promise<void>;
  onUpdateNotebookMessages: (notebookId: string, messages: ChatMessage[]) => Promise<void>;
  onUpdateNotebookArtifacts: (notebookId: string, artifacts: NotebookArtifact[]) => Promise<void>;
  onDeleteNotebook: (notebookId: string) => Promise<void>;
  onSaveArtifactAsNote: (title: string, content: string, collection: NoteCollection) => Promise<void>;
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
  selectedNotebookId,
  onSelectNotebookId,
  onCreateNotebook,
  onUpdateNotebookSources,
  onUpdateNotebookMessages,
  onUpdateNotebookArtifacts,
  onDeleteNotebook,
  onSaveArtifactAsNote,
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
  const [nbBusy, setNbBusy] = useState(false);
  const [studioGenerating, setStudioGenerating] = useState<string | null>(null);
  const [flippedCardMap, setFlippedCardMap] = useState<Record<string, boolean>>({});

  // --- Chat State ---
  const [selectedChatId, setSelectedChatId] = useState<string | null>(aiChats[0]?.id || null);
  const [chatInput, setChatInput] = useState('');
  const [chatStreamingText, setChatStreamingText] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  const activeNotebook = useMemo(
    () => notebooks.find((n) => n.id === selectedNotebookId) || notebooks[0] || null,
    [notebooks, selectedNotebookId]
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
    const next = activeNotebook.sources.filter((s) => s.id !== sourceId);
    await onUpdateNotebookSources(activeNotebook.id, next);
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
        },
        (acc) => setNbStreamingText(acc)
      );

      const assistantMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'assistant',
        content: reply || 'No response generated.',
        createdAtIso: new Date().toISOString(),
      };
      await onUpdateNotebookMessages(activeNotebook.id, [...nextWithUser, assistantMsg]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Notebook query failed', 'error');
    } finally {
      setNbStreamingText('');
      setNbBusy(false);
    }
  };

  const handleRunStudioGenerator = async (
    kind: 'study-guide' | 'briefing-outline' | 'flashcards'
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
  const handleSendChat = async (promptOverride?: string) => {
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

    try {
      await onUpdateChatMessages(chat.id, nextWithUser, nextTitle);
      const reply = await streamGeminiChat(
        {
          history: chat.messages.map((m) => ({ role: m.role, content: m.content })),
          message: text,
          workspaceContext: chat.includeWorkspaceContext
            ? workspaceContextSnapshot
            : undefined,
        },
        (acc) => setChatStreamingText(acc)
      );

      const assistantMsg: ChatMessage = {
        id: makeSafeId('msg'),
        role: 'assistant',
        content: reply || 'No response generated.',
        createdAtIso: new Date().toISOString(),
      };
      await onUpdateChatMessages(chat.id, [...nextWithUser, assistantMsg], nextTitle);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini chat failed', 'error');
    } finally {
      setChatStreamingText('');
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
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              studioMode === 'notebook'
                ? 'bg-[#FFFDF9] text-[#1E221F] shadow-xs'
                : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Research Notebooks
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              studioMode === 'chat'
                ? 'bg-[#FFFDF9] text-[#1E221F] shadow-xs'
                : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Workspace Chat
          </button>
        </div>
      </div>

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
                  {activeNotebook.sources.map((src) => (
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
                          <span className="text-[11px] text-[#5E635C]">{src.kind}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveSource(src.id)}
                        aria-label="Remove source"
                        className="text-[#5E635C] hover:text-[#B03A3A]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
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
                <div className="pb-4 border-b border-[#EFEAE0]">
                  <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
                    {activeNotebook.title}
                  </h2>
                  <p className="text-xs text-[#5E635C]">
                    Answers are grounded strictly in your{' '}
                    <span className="tabular-nums-mono">
                      {activeNotebook.sources.filter((s) => s.enabled).length}
                    </span>{' '}
                    enabled sources
                  </p>
                </div>

                <div className="flex-1 overflow-y-auto py-5 space-y-5 max-h-[460px]">
                  {activeNotebook.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`text-sm ${
                        m.role === 'user'
                          ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 ml-8'
                          : 'aranya-prose pr-4'
                      }`}
                    >
                      <p className="text-[11px] font-medium text-[#5E635C] mb-1">
                        {m.role === 'user' ? 'You' : 'Aranya Notebook · Gemini'}
                      </p>
                      {m.role === 'user' ? (
                        <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                      ) : (
                        <Markdown>{m.content}</Markdown>
                      )}
                    </div>
                  ))}

                  {nbStreamingText && (
                    <div className="aranya-prose text-sm pr-4">
                      <p className="text-[11px] font-medium text-[#2D4A3E] mb-1">
                        Synthesizing from sources...
                      </p>
                      <Markdown>{nbStreamingText}</Markdown>
                    </div>
                  )}

                  {activeNotebook.messages.length === 0 && !nbStreamingText && (
                    <div className="py-10 text-center space-y-2">
                      <p className="text-sm text-[#5E635C]">
                        Ask a question across your selected sources—for example, comparing two lecture concepts or extracting open research questions.
                      </p>
                    </div>
                  )}
                </div>

                <form onSubmit={handleAskNotebook} className="pt-4 border-t border-[#EFEAE0] flex gap-2">
                  <input
                    type="text"
                    value={nbQuestion}
                    onChange={(e) => setNbQuestion(e.target.value)}
                    placeholder="Ask across your selected sources..."
                    disabled={nbBusy}
                    className="flex-1 px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  />
                  <button
                    type="submit"
                    disabled={nbBusy || !nbQuestion.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    {nbBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Ask
                  </button>
                </form>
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
                  { id: 'study-guide', label: 'Generate Study Guide & Concepts' },
                  { id: 'briefing-outline', label: 'Generate Essay / Briefing Outline' },
                  { id: 'flashcards', label: 'Generate Active-Recall Flashcards' },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={!activeNotebook || Boolean(studioGenerating)}
                  onClick={() => void handleRunStudioGenerator(btn.id)}
                  className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-[#2D4A3E]" />
                    {btn.label}
                  </span>
                  {studioGenerating === btn.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                </button>
              ))}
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
                              art.kind === 'briefing-outline' ? 'Essays & Drafts' : 'Course Notes'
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
                      <div className="space-y-2">
                        {art.flashcards.map((fc, idx) => {
                          const key = `${art.id}-${idx}`;
                          const flipped = Boolean(flippedCardMap[key]);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() =>
                                setFlippedCardMap((prev) => ({ ...prev, [key]: !prev[key] }))
                              }
                              className="w-full text-left p-3 bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg space-y-1 transition-colors hover:border-[#2D4A3E]"
                            >
                              <p className="text-[10px] uppercase tracking-wider text-[#A84B2F] font-medium">
                                {flipped ? 'Answer' : `Card ${idx + 1} · Click to reveal`}
                              </p>
                              <p className="text-xs text-[#1E221F] leading-relaxed">
                                {flipped ? fc.back : fc.front}
                              </p>
                              {flipped && fc.sourceRef && (
                                <p className="text-[10px] text-[#5E635C]">
                                  Source: {fc.sourceRef}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="aranya-prose text-xs text-[#1E221F] max-h-60 overflow-y-auto">
                        <Markdown>{art.content || ''}</Markdown>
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
          <section className="lg:col-span-9 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 flex flex-col min-h-[600px]">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFEAE0]">
              <div>
                <h2 className="font-editorial text-xl font-medium">
                  {activeChat?.title || 'Aranya Companion Chat'}
                </h2>
                <p className="text-xs text-[#5E635C]">Powered by Gemini · Persisted to cloud sync</p>
              </div>

              {activeChat && (
                <label className="inline-flex items-center gap-2 text-xs text-[#1E221F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeChat.includeWorkspaceContext}
                    onChange={(e) => void onToggleChatContext(activeChat.id, e.target.checked)}
                    className="rounded accent-[#2D4A3E]"
                  />
                  <span>Include live Sankalpas, Goals & Deadlines context</span>
                </label>
              )}
            </div>

            <div className="flex-1 overflow-y-auto py-5 space-y-5 max-h-[450px]">
              {(activeChat?.messages || []).map((m) => (
                <div
                  key={m.id}
                  className={`text-sm ${
                    m.role === 'user'
                      ? 'bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 ml-12'
                      : 'aranya-prose max-w-[70ch]'
                  }`}
                >
                  <p className="text-[11px] font-medium text-[#5E635C] mb-1">
                    {m.role === 'user' ? 'You' : 'Aranya · Gemini'}
                  </p>
                  {m.role === 'user' ? (
                    <p className="text-[#1E221F] whitespace-pre-wrap">{m.content}</p>
                  ) : (
                    <Markdown>{m.content}</Markdown>
                  )}
                </div>
              ))}

              {chatStreamingText && (
                <div className="aranya-prose text-sm max-w-[70ch]">
                  <p className="text-[11px] font-medium text-[#2D4A3E] mb-1">Aranya · Gemini</p>
                  <Markdown>{chatStreamingText}</Markdown>
                </div>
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
                      <button
                        key={starter}
                        type="button"
                        onClick={() => void handleSendChat(starter)}
                        className="text-left p-3.5 text-xs text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="pt-4 border-t border-[#EFEAE0] flex gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask Aranya Companion..."
                disabled={chatBusy}
                className="flex-1 px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {chatBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
