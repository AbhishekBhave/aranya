import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Briefcase,
  Calendar,
  Check,
  Clock,
  FileText,
  FolderKanban,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LIFE_PILLARS,
  LIMITS,
  type GoalItem,
  type LifePillar,
  type NoteItem,
  type ProjectDeliverable,
  type ProjectItem,
  type TaskItem,
} from '../types/aranya';
import { getTodayKey, makeSafeId } from '../lib/firestore';
import { ARANYA_EASE, ARANYA_SPRING, StaggerItem, StaggerList } from '../components/MotionPrimitives';
import { LotusDivider } from '../components/SacredMotifs';

export interface ProjectsVenturesViewProps {
  showDevanagari: boolean;
  projects: ProjectItem[];
  goals: GoalItem[];
  tasks: TaskItem[];
  notes: NoteItem[];
  sankalpaIds: string[];
  onCreateProject: (input: {
    title: string;
    summary?: string;
    pillar: LifePillar;
    linkedGoalId?: string;
    targetDate?: string;
  }) => Promise<string>;
  onUpdateProject: (
    projectId: string,
    patch: Partial<
      Pick<
        ProjectItem,
        'title' | 'summary' | 'status' | 'pillar' | 'linkedGoalId' | 'targetDate' | 'deliverables'
      >
    >
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onStartFocusForProject: (project: ProjectItem) => void;
  onCreateProjectTask: (input: {
    title: string;
    project: ProjectItem;
    dueDate?: string;
  }) => Promise<void>;
  onToggleTask: (task: TaskItem) => Promise<void>;
  onToggleSankalpa: (taskId: string) => Promise<void>;
  onOpenNote: (noteId: string) => void;
  onCreateProjectNote: (
    project: ProjectItem,
    collection: 'Ventures & Work' | 'Meetings',
    title: string
  ) => Promise<void>;
  onLinkNoteToProject: (noteId: string, projectId: string) => Promise<void>;
  onUnlinkNoteFromProject: (noteId: string) => Promise<void>;
}

type StatusFilter = 'active' | 'paused' | 'completed' | 'all';

const STATUS_FILTER_OPTIONS: { id: StatusFilter; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'paused', label: 'Paused' },
  { id: 'completed', label: 'Completed' },
  { id: 'all', label: 'All' },
];

const PROJECT_STATUS_META: Record<
  ProjectItem['status'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-[#E5EFE9] text-[#2D4A3E] border-[#C6DDD0]',
    dotClass: 'bg-[#2D4A3E]',
  },
  paused: {
    label: 'Paused',
    badgeClass: 'bg-[#FBF3E4] text-[#8A5D12] border-[#EAD6AF]',
    dotClass: 'bg-[#C2851E]',
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-[#EFEAE0] text-[#5E635C] border-[#DDD5C7]',
    dotClass: 'bg-[#5E635C]',
  },
};

function formatHoursLogged(minutes: number): string {
  const hrs = Math.round((Math.max(0, minutes) / 60) * 10) / 10;
  return `${hrs}h`;
}

export function ProjectsVenturesView({
  showDevanagari,
  projects,
  goals,
  tasks,
  notes,
  sankalpaIds,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onStartFocusForProject,
  onCreateProjectTask,
  onToggleTask,
  onToggleSankalpa,
  onOpenNote,
  onCreateProjectNote,
  onLinkNoteToProject,
  onUnlinkNoteFromProject,
}: ProjectsVenturesViewProps) {
  // Filters & portfolio selection
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [pillarFilter, setPillarFilter] = useState<LifePillar | 'All'>('All');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    projects[0]?.id ?? null
  );

  // Create project collapsible form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newPillar, setNewPillar] = useState<LifePillar>('Karma');
  const [newLinkedGoalId, setNewLinkedGoalId] = useState('');
  const [newTargetDate, setNewTargetDate] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);

  // Inline project header editing
  const [titleDraft, setTitleDraft] = useState('');
  const [summaryDraft, setSummaryDraft] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Deliverables state
  const [newDeliverableTitle, setNewDeliverableTitle] = useState('');
  const [newDeliverableDueDate, setNewDeliverableDueDate] = useState('');
  const [editingDeliverableId, setEditingDeliverableId] = useState<string | null>(null);
  const [editDeliverableTitle, setEditDeliverableTitle] = useState('');
  const [editDeliverableDueDate, setEditDeliverableDueDate] = useState('');

  // Project task queue state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [isAddingTask, setIsAddingTask] = useState(false);

  // Connected notes state
  const [pendingNoteCollection, setPendingNoteCollection] = useState<
    'Ventures & Work' | 'Meetings' | null
  >(null);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [isCreatingNote, setIsCreatingNote] = useState(false);

  const createTitleInputRef = useRef<HTMLInputElement | null>(null);
  const noteTitleInputRef = useRef<HTMLInputElement | null>(null);

  const activeGoals = useMemo(
    () => goals.filter((g) => g.status === 'active'),
    [goals]
  );

  // Map open task counts by projectId in a single pass
  const openTaskCountByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      if (t.projectId && t.status === 'todo') {
        counts.set(t.projectId, (counts.get(t.projectId) || 0) + 1);
      }
    }
    return counts;
  }, [tasks]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      active: 0,
      paused: 0,
      completed: 0,
      all: projects.length,
    };
    for (const p of projects) {
      counts[p.status] += 1;
    }
    return counts;
  }, [projects]);

  const filteredProjects = useMemo(
    () =>
      projects.filter((p) => {
        const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
        const matchesPillar = pillarFilter === 'All' || p.pillar === pillarFilter;
        return matchesStatus && matchesPillar;
      }),
    [projects, statusFilter, pillarFilter]
  );

  const selectedProject = useMemo(() => {
    if (filteredProjects.length === 0) return null;
    return filteredProjects.find((p) => p.id === selectedProjectId) ?? filteredProjects[0];
  }, [filteredProjects, selectedProjectId]);

  const selectedProjectIdResolved = selectedProject?.id ?? null;

  // Reset transient inline edit state when switching projects
  useEffect(() => {
    setIsEditingTitle(false);
    setIsEditingSummary(false);
    setConfirmDeleteId(null);
    setEditingDeliverableId(null);
    setPendingNoteCollection(null);
    setNewNoteTitle('');
  }, [selectedProjectIdResolved]);

  // Keep inline drafts synchronized when not actively editing
  useEffect(() => {
    if (!selectedProject) {
      setTitleDraft('');
      setSummaryDraft('');
      return;
    }
    if (!isEditingTitle) {
      setTitleDraft(selectedProject.title);
    }
    if (!isEditingSummary) {
      setSummaryDraft(selectedProject.summary || '');
    }
  }, [selectedProject, isEditingTitle, isEditingSummary]);

  useEffect(() => {
    if (showCreateForm) {
      requestAnimationFrame(() => createTitleInputRef.current?.focus());
    }
  }, [showCreateForm]);

  useEffect(() => {
    if (pendingNoteCollection) {
      requestAnimationFrame(() => {
        noteTitleInputRef.current?.focus();
        noteTitleInputRef.current?.select();
      });
    }
  }, [pendingNoteCollection]);

  const sankalpaSet = useMemo(() => new Set(sankalpaIds), [sankalpaIds]);

  const projectTasks = useMemo(() => {
    if (!selectedProject) return [];
    const matched = tasks.filter((t) => t.projectId === selectedProject.id);
    // Open tasks first, completed tasks below
    return [...matched].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
  }, [tasks, selectedProject]);

  const projectNotes = useMemo(
    () => (selectedProject ? notes.filter((n) => n.linkedProjectId === selectedProject.id) : []),
    [notes, selectedProject]
  );

  const unlinkedNotes = useMemo(
    () => notes.filter((n) => !n.linkedProjectId),
    [notes]
  );

  const selectableGoalsForProject = useMemo(() => {
    if (!selectedProject?.linkedGoalId) return activeGoals;
    if (activeGoals.some((g) => g.id === selectedProject.linkedGoalId)) return activeGoals;
    const currentLinked = goals.find((g) => g.id === selectedProject.linkedGoalId);
    return currentLinked ? [currentLinked, ...activeGoals] : activeGoals;
  }, [activeGoals, goals, selectedProject]);

  const linkedGoal = useMemo(
    () =>
      selectedProject?.linkedGoalId
        ? goals.find((g) => g.id === selectedProject.linkedGoalId) ?? null
        : null,
    [goals, selectedProject]
  );

  // Handlers
  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle || isCreatingProject) return;
    setIsCreatingProject(true);
    try {
      const createdId = await onCreateProject({
        title: trimmedTitle.slice(0, LIMITS.PROJECT_TITLE_MAX),
        summary: newSummary.trim() ? newSummary.trim().slice(0, LIMITS.PROJECT_SUMMARY_MAX) : undefined,
        pillar: newPillar,
        linkedGoalId: newLinkedGoalId || undefined,
        targetDate: newTargetDate || undefined,
      });
      setNewTitle('');
      setNewSummary('');
      setNewPillar('Karma');
      setNewLinkedGoalId('');
      setNewTargetDate('');
      setShowCreateForm(false);
      if (statusFilter !== 'all' && statusFilter !== 'active') {
        setStatusFilter('active');
      }
      if (pillarFilter !== 'All' && pillarFilter !== newPillar) {
        setPillarFilter('All');
      }
      setSelectedProjectId(createdId);
    } finally {
      setIsCreatingProject(false);
    }
  };

  const commitTitleEdit = async () => {
    if (!selectedProject) return;
    const trimmed = titleDraft.trim().slice(0, LIMITS.PROJECT_TITLE_MAX);
    setIsEditingTitle(false);
    if (!trimmed) {
      setTitleDraft(selectedProject.title);
      return;
    }
    if (trimmed !== selectedProject.title) {
      await onUpdateProject(selectedProject.id, { title: trimmed });
    }
  };

  const commitSummaryEdit = async () => {
    if (!selectedProject) return;
    const trimmed = summaryDraft.trim().slice(0, LIMITS.PROJECT_SUMMARY_MAX);
    setIsEditingSummary(false);
    if (trimmed !== (selectedProject.summary || '')) {
      await onUpdateProject(selectedProject.id, { summary: trimmed });
    }
  };

  const handleAddDeliverable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const title = newDeliverableTitle.trim().slice(0, 200);
    if (!title || selectedProject.deliverables.length >= LIMITS.MAX_PROJECT_DELIVERABLES) return;
    const next: ProjectDeliverable[] = [
      ...selectedProject.deliverables,
      {
        id: makeSafeId('deliv'),
        title,
        completed: false,
        dueDate: newDeliverableDueDate || undefined,
      },
    ];
    await onUpdateProject(selectedProject.id, { deliverables: next });
    setNewDeliverableTitle('');
    setNewDeliverableDueDate('');
  };

  const handleToggleDeliverable = async (deliverableId: string) => {
    if (!selectedProject) return;
    const next = selectedProject.deliverables.map((d) =>
      d.id === deliverableId ? { ...d, completed: !d.completed } : d
    );
    await onUpdateProject(selectedProject.id, { deliverables: next });
  };

  const handleStartEditDeliverable = (d: ProjectDeliverable) => {
    setEditingDeliverableId(d.id);
    setEditDeliverableTitle(d.title);
    setEditDeliverableDueDate(d.dueDate || '');
  };

  const handleSaveDeliverableEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !editingDeliverableId) return;
    const trimmed = editDeliverableTitle.trim().slice(0, 200);
    if (!trimmed) return;
    const next = selectedProject.deliverables.map((d) =>
      d.id === editingDeliverableId
        ? { ...d, title: trimmed, dueDate: editDeliverableDueDate || undefined }
        : d
    );
    setEditingDeliverableId(null);
    await onUpdateProject(selectedProject.id, { deliverables: next });
  };

  const handleMoveDeliverable = async (index: number, direction: -1 | 1) => {
    if (!selectedProject) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= selectedProject.deliverables.length) return;
    const next = [...selectedProject.deliverables];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    await onUpdateProject(selectedProject.id, { deliverables: next });
  };

  const handleDeleteDeliverable = async (deliverableId: string) => {
    if (!selectedProject) return;
    const next = selectedProject.deliverables.filter((d) => d.id !== deliverableId);
    await onUpdateProject(selectedProject.id, { deliverables: next });
  };

  const handleAddProjectTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || isAddingTask) return;
    const title = newTaskTitle.trim().slice(0, LIMITS.TASK_TITLE_MAX);
    if (!title) return;
    setIsAddingTask(true);
    try {
      await onCreateProjectTask({
        title,
        project: selectedProject,
        dueDate: newTaskDueDate || undefined,
      });
      setNewTaskTitle('');
      setNewTaskDueDate('');
    } finally {
      setIsAddingTask(false);
    }
  };

  const handleStartQuickNote = (collection: 'Ventures & Work' | 'Meetings') => {
    if (!selectedProject) return;
    setPendingNoteCollection(collection);
    const defaultTitle =
      collection === 'Ventures & Work'
        ? `${selectedProject.title} — Spec`
        : `${selectedProject.title} — Meeting (${getTodayKey()})`;
    setNewNoteTitle(defaultTitle.slice(0, LIMITS.NOTE_TITLE_MAX));
  };

  const handleCreateQuickNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !pendingNoteCollection || isCreatingNote) return;
    const title = newNoteTitle.trim().slice(0, LIMITS.NOTE_TITLE_MAX);
    if (!title) return;
    setIsCreatingNote(true);
    try {
      await onCreateProjectNote(selectedProject, pendingNoteCollection, title);
      setPendingNoteCollection(null);
      setNewNoteTitle('');
    } finally {
      setIsCreatingNote(false);
    }
  };

  const deliverableDoneCount = selectedProject
    ? selectedProject.deliverables.filter((d) => d.completed).length
    : 0;
  const deliverableTotalCount = selectedProject ? selectedProject.deliverables.length : 0;
  const deliverablePct =
    deliverableTotalCount > 0
      ? Math.round((deliverableDoneCount / deliverableTotalCount) * 100)
      : 0;

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Ventures, Consulting &amp; Project Execution</span>
            {showDevanagari ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">कर्म</span>
              </>
            ) : null}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">
            Projects &amp; Ventures
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            aria-expanded={showCreateForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-lg transition-[background-color,transform] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E] focus-visible:ring-offset-2"
          >
            {showCreateForm ? (
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {showCreateForm ? 'Close Form' : 'New Project'}
          </button>
        </div>
      </div>

      {/* Collapsible Create Project Form */}
      <AnimatePresence initial={false}>
        {showCreateForm ? (
          <motion.form
            key="create-project-form"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: ARANYA_EASE }}
            onSubmit={(e) => void handleCreateProjectSubmit(e)}
            className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 shadow-[0_1px_2px_rgba(30,34,31,0.04)] space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#EFEAE0] pb-3">
              <div>
                <h2 className="font-editorial text-lg font-medium text-[#1E221F]">
                  Initiate New Project or Venture
                </h2>
                <p className="text-xs text-[#5E635C]">
                  Anchor deliverables, tasks, specs, and deep work under a dedicated workspace.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label
                  htmlFor="new-project-title"
                  className="block text-xs font-medium text-[#5E635C] mb-1.5"
                >
                  Project Title
                </label>
                <input
                  ref={createTitleInputRef}
                  id="new-project-title"
                  type="text"
                  required
                  maxLength={LIMITS.PROJECT_TITLE_MAX}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Aranya v2 Launch / Advisory Sprint for Meridian"
                  className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-project-pillar"
                  className="block text-xs font-medium text-[#5E635C] mb-1.5"
                >
                  Life Pillar
                </label>
                <select
                  id="new-project-pillar"
                  value={newPillar}
                  onChange={(e) => setNewPillar(e.target.value as LifePillar)}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  {LIFE_PILLARS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                      {showDevanagari ? ` · ${p.devanagari}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-project-summary"
                className="block text-xs font-medium text-[#5E635C] mb-1.5"
              >
                Summary &amp; Scope (optional)
              </label>
              <textarea
                id="new-project-summary"
                rows={2}
                maxLength={LIMITS.PROJECT_SUMMARY_MAX}
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                placeholder="Core thesis, client mandate, or definition of shipped..."
                className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] resize-y"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="new-project-goal"
                  className="block text-xs font-medium text-[#5E635C] mb-1.5"
                >
                  Linked 90-Day Goal (optional)
                </label>
                <select
                  id="new-project-goal"
                  value={newLinkedGoalId}
                  onChange={(e) => setNewLinkedGoalId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  <option value="">No linked goal</option>
                  {activeGoals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} ({g.pillar})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="new-project-target-date"
                  className="block text-xs font-medium text-[#5E635C] mb-1.5"
                >
                  Target Date (optional)
                </label>
                <input
                  id="new-project-target-date"
                  type="date"
                  value={newTargetDate}
                  onChange={(e) => setNewTargetDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg tabular-nums-mono focus:outline-none focus:border-[#2D4A3E]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCreatingProject || !newTitle.trim()}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] disabled:opacity-50 active:scale-[0.96] rounded-lg transition-[background-color,transform,opacity]"
              >
                {isCreatingProject ? 'Creating…' : 'Create Project'}
              </button>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>

      {/* Main Empty State vs Portfolio Split Workspace */}
      {projects.length === 0 ? (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-10 text-center space-y-3 shadow-[0_1px_2px_rgba(30,34,31,0.04)]">
          <Briefcase className="w-7 h-7 text-[#5E635C] mx-auto" aria-hidden="true" />
          <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
            No projects or ventures yet
          </h2>
          <p className="text-sm text-[#5E635C] max-w-md mx-auto">
            Create your first venture, client engagement, or build track to coordinate deliverables, execution tasks, meeting notes, and Ekagrata focus blocks.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-lg transition-[background-color,transform]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Portfolio Rail */}
          <aside
            aria-label="Project portfolio"
            className="lg:col-span-4 space-y-3"
          >
            {/* Status Filter Pills */}
            <div
              role="group"
              aria-label="Filter projects by status"
              className="grid grid-cols-4 gap-1 p-1 bg-[#EFEAE0] rounded-xl"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const isSelected = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`relative px-2 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isSelected ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
                    }`}
                  >
                    {isSelected ? (
                      <motion.span
                        layoutId="projects-status-pill"
                        transition={ARANYA_SPRING}
                        className="absolute inset-0 bg-[#FFFDF9] rounded-lg shadow-xs"
                      />
                    ) : null}
                    <span className="relative z-10 inline-flex items-center justify-center gap-1">
                      <span>{opt.label}</span>
                      <span className="text-[10px] text-[#5E635C] tabular-nums-mono">
                        {statusCounts[opt.id]}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Compact LifePillar Filter */}
            <div
              role="group"
              aria-label="Filter projects by life pillar"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(['All', ...LIFE_PILLARS.map((p) => p.id)] as (LifePillar | 'All')[]).map(
                (pillar) => {
                  const active = pillarFilter === pillar;
                  return (
                    <button
                      key={pillar}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPillarFilter(pillar)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                          : 'bg-[#FFFDF9] text-[#5E635C] border-[#E2DBD0] hover:border-[#2D4A3E]/50 hover:text-[#1E221F]'
                      }`}
                    >
                      {pillar}
                    </button>
                  );
                }
              )}
            </div>

            {/* Portfolio Cards */}
            {filteredProjects.length === 0 ? (
              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 text-center space-y-2.5">
                <FolderKanban className="w-5 h-5 text-[#5E635C] mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-[#1E221F]">No matching projects</p>
                <p className="text-xs text-[#5E635C]">
                  Try another status or pillar filter, or create a new project.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setPillarFilter('All');
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors"
                >
                  Show all projects
                </button>
              </div>
            ) : (
              <StaggerList className="space-y-2.5">
                {filteredProjects.map((project) => {
                  const isActive = selectedProject?.id === project.id;
                  const doneCount = project.deliverables.filter((d) => d.completed).length;
                  const totalCount = project.deliverables.length;
                  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
                  const openTasks = openTaskCountByProject.get(project.id) || 0;
                  const statusMeta = PROJECT_STATUS_META[project.status];

                  return (
                    <StaggerItem key={project.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedProjectId(project.id)}
                        aria-current={isActive ? 'true' : undefined}
                        className={`w-full text-left p-4 rounded-xl border transition-[background-color,border-color,box-shadow] ${
                          isActive
                            ? 'bg-[#E5EFE9]/70 border-[#2D4A3E] shadow-[0_2px_8px_rgba(45,74,62,0.08)]'
                            : 'bg-[#FFFDF9] border-[#E2DBD0] hover:bg-[#EFEAE0]/50 hover:border-[#C5BDB0]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded-full border ${statusMeta.badgeClass}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}
                              aria-hidden="true"
                            />
                            {statusMeta.label}
                          </span>
                          <span className="text-[11px] font-medium text-[#5E635C]">
                            {project.pillar}
                          </span>
                        </div>

                        <p className="font-medium text-sm text-[#1E221F] mt-2 leading-snug">
                          {project.title}
                        </p>

                        {/* Deliverable progress bar */}
                        <div className="mt-3 space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-[#5E635C] tabular-nums-mono">
                            <span>Deliverables</span>
                            <span>
                              {doneCount} / {totalCount}
                            </span>
                          </div>
                          <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full bg-[#2D4A3E] rounded-full transition-[width] duration-300"
                            />
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#5E635C] tabular-nums-mono">
                          <span>
                            {openTasks} open task{openTasks === 1 ? '' : 's'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatHoursLogged(project.focusMinutesLogged)} logged</span>
                          {project.targetDate ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Due {project.targetDate}</span>
                            </>
                          ) : null}
                        </div>
                      </button>
                    </StaggerItem>
                  );
                })}
              </StaggerList>
            )}
          </aside>

          {/* Right Project Execution Workspace */}
          {selectedProject ? (
            <section
              aria-label={`Project workspace: ${selectedProject.title}`}
              className="lg:col-span-8 bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 shadow-[0_1px_4px_rgba(30,34,31,0.04)] space-y-6"
            >
              {/* Header & Meta */}
              <div className="space-y-5 border-b border-[#EFEAE0] pb-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E635C] tabular-nums-mono">
                      <span>{selectedProject.pillar}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatHoursLogged(selectedProject.focusMinutesLogged)} Ekagrata logged
                      </span>
                      {selectedProject.targetDate ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Target {selectedProject.targetDate}</span>
                        </>
                      ) : null}
                    </div>

                    {/* Inline Editable Title */}
                    {isEditingTitle ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label="Project title"
                          maxLength={LIMITS.PROJECT_TITLE_MAX}
                          autoFocus
                          value={titleDraft}
                          onChange={(e) => setTitleDraft(e.target.value)}
                          onBlur={() => void commitTitleEdit()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitTitleEdit();
                            } else if (e.key === 'Escape') {
                              setTitleDraft(selectedProject.title);
                              setIsEditingTitle(false);
                            }
                          }}
                          className="w-full font-editorial text-2xl font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#2D4A3E] rounded-lg px-3 py-1 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 group">
                        <h2
                          onClick={() => setIsEditingTitle(true)}
                          className="font-editorial text-2xl font-medium text-[#1E221F] cursor-text"
                        >
                          {selectedProject.title}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setIsEditingTitle(true)}
                          aria-label="Edit project title"
                          className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    {/* Inline Editable Summary */}
                    {isEditingSummary ? (
                      <div className="space-y-1.5">
                        <textarea
                          aria-label="Project summary"
                          rows={2}
                          maxLength={LIMITS.PROJECT_SUMMARY_MAX}
                          autoFocus
                          value={summaryDraft}
                          onChange={(e) => setSummaryDraft(e.target.value)}
                          onBlur={() => void commitSummaryEdit()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setSummaryDraft(selectedProject.summary || '');
                              setIsEditingSummary(false);
                            }
                          }}
                          placeholder="Add project thesis, scope, or success criteria..."
                          className="w-full text-sm text-[#1E221F] bg-[#F7F4EC] border border-[#2D4A3E] rounded-lg px-3 py-2 focus:outline-none resize-y"
                        />
                        <p className="text-[11px] text-[#5E635C]">
                          Click outside to save · Esc to cancel
                        </p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsEditingSummary(true)}
                        className="text-left text-sm text-[#5E635C] hover:text-[#1E221F] transition-colors block w-full"
                      >
                        {selectedProject.summary ? (
                          <span>{selectedProject.summary}</span>
                        ) : (
                          <span className="italic text-[#8C877C]">
                            + Add project summary, scope, or desired outcome…
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Primary Workspace Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartFocusForProject(selectedProject)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-lg transition-[background-color,transform] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E] focus-visible:ring-offset-1"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      Start Focus Block
                    </button>

                    {confirmDeleteId === selectedProject.id ? (
                      <div className="inline-flex items-center gap-1.5 bg-[#FDF2F2] border border-[#E5A9A9] rounded-lg px-2 py-1">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteProject(selectedProject.id);
                          }}
                          className="px-2 py-1 text-xs font-medium text-[#FFFDF9] bg-[#B03A3A] hover:bg-[#922D2D] rounded-md transition-colors"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-xs text-[#5E635C] hover:text-[#1E221F]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedProject.id)}
                        aria-label="Delete project"
                        title="Delete project"
                        className="p-2 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#FDF2F2] rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Project Meta Controls: Status, Pillar, Target Date, Linked Goal */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                  {/* Status selector */}
                  <div className="md:col-span-4 space-y-1">
                    <span className="block text-[11px] font-medium text-[#5E635C]">Status</span>
                    <div
                      role="group"
                      aria-label="Project status"
                      className="grid grid-cols-3 gap-1 p-1 bg-[#EFEAE0] rounded-lg"
                    >
                      {(['active', 'paused', 'completed'] as const).map((statusOpt) => {
                        const active = selectedProject.status === statusOpt;
                        return (
                          <button
                            key={statusOpt}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              void onUpdateProject(selectedProject.id, { status: statusOpt })
                            }
                            className={`px-2 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                              active
                                ? 'bg-[#FFFDF9] text-[#1E221F] shadow-xs'
                                : 'text-[#5E635C] hover:text-[#1E221F]'
                            }`}
                          >
                            {statusOpt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pillar selector */}
                  <div className="md:col-span-3 space-y-1">
                    <label
                      htmlFor="project-meta-pillar"
                      className="block text-[11px] font-medium text-[#5E635C]"
                    >
                      Pillar
                    </label>
                    <select
                      id="project-meta-pillar"
                      value={selectedProject.pillar}
                      onChange={(e) =>
                        void onUpdateProject(selectedProject.id, {
                          pillar: e.target.value as LifePillar,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                    >
                      {LIFE_PILLARS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Target date */}
                  <div className="md:col-span-5 space-y-1">
                    <label
                      htmlFor="project-meta-target-date"
                      className="block text-[11px] font-medium text-[#5E635C]"
                    >
                      Target Date
                    </label>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <input
                          id="project-meta-target-date"
                          type="date"
                          value={selectedProject.targetDate || ''}
                          onChange={(e) =>
                            void onUpdateProject(selectedProject.id, {
                              targetDate: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg tabular-nums-mono focus:outline-none focus:border-[#2D4A3E]"
                        />
                      </div>
                      {selectedProject.targetDate ? (
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateProject(selectedProject.id, { targetDate: '' })
                          }
                          aria-label="Clear target date"
                          title="Clear target date"
                          className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Linked 90-day Goal Selector + Effort Rhythm note */}
                <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-3.5 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label
                      htmlFor="project-linked-goal"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E221F]"
                    >
                      <Target className="w-3.5 h-3.5 text-[#A84B2F]" aria-hidden="true" />
                      <span>Linked 90-Day Goal</span>
                    </label>

                    <select
                      id="project-linked-goal"
                      value={selectedProject.linkedGoalId || ''}
                      onChange={(e) =>
                        void onUpdateProject(selectedProject.id, {
                          linkedGoalId: e.target.value,
                        })
                      }
                      className="sm:max-w-xs w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                    >
                      <option value="">No linked 90-day goal</option>
                      {selectableGoalsForProject.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title} ({g.pillar} · {g.completedFocusBlocks}/{g.targetFocusBlocks}{' '}
                          blocks)
                        </option>
                      ))}
                    </select>
                  </div>

                  <p className="text-[11px] text-[#5E635C]">
                    Project Focus Blocks started here also advance the linked 90-day Goal&apos;s{' '}
                    <span className="font-medium text-[#A84B2F]">Effort Rhythm</span>
                    {linkedGoal ? (
                      <span className="tabular-nums-mono text-[#1E221F]">
                        {' '}
                        ({linkedGoal.completedFocusBlocks} / {linkedGoal.targetFocusBlocks} blocks
                        completed)
                      </span>
                    ) : null}
                    .
                  </p>
                </div>
              </div>

              {/* Section 1: Deliverables & Milestones */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#5E635C] uppercase tracking-wider">
                    Deliverables &amp; Milestones
                  </h3>
                  <span className="text-xs text-[#5E635C] tabular-nums-mono">
                    {deliverableDoneCount} / {deliverableTotalCount} shipped ({deliverablePct}%)
                  </span>
                </div>

                {deliverableTotalCount > 0 ? (
                  <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${deliverablePct}%` }}
                      className="h-full bg-[#2D4A3E] rounded-full transition-[width] duration-300"
                    />
                  </div>
                ) : null}

                <div className="divide-y divide-[#EFEAE0]">
                  {selectedProject.deliverables.map((deliv, index) => {
                    const isEditingThis = editingDeliverableId === deliv.id;
                    return (
                      <div key={deliv.id} className="py-2.5 flex items-center justify-between gap-2 group">
                        {isEditingThis ? (
                          <form
                            onSubmit={(e) => void handleSaveDeliverableEdit(e)}
                            className="flex-1 flex flex-wrap items-center gap-2"
                          >
                            <input
                              type="text"
                              aria-label="Edit deliverable title"
                              autoFocus
                              maxLength={200}
                              value={editDeliverableTitle}
                              onChange={(e) => setEditDeliverableTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setEditingDeliverableId(null);
                                }
                              }}
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 text-sm bg-[#F7F4EC] border border-[#2D4A3E] rounded-lg focus:outline-none"
                            />
                            <input
                              type="date"
                              aria-label="Edit deliverable due date"
                              value={editDeliverableDueDate}
                              onChange={(e) => setEditDeliverableDueDate(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg tabular-nums-mono focus:outline-none focus:border-[#2D4A3E]"
                            />
                            <button
                              type="submit"
                              className="px-2.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDeliverableId(null)}
                              className="px-2 py-1.5 text-xs text-[#5E635C] hover:text-[#1E221F]"
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleDeliverable(deliv.id)}
                                aria-label={
                                  deliv.completed
                                    ? `Mark "${deliv.title}" incomplete`
                                    : `Mark "${deliv.title}" complete`
                                }
                                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  deliv.completed
                                    ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                                    : 'border-[#C5BDB0] hover:border-[#2D4A3E]'
                                }`}
                              >
                                {deliv.completed ? (
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                ) : null}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleStartEditDeliverable(deliv)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <p
                                  className={`text-sm leading-snug ${
                                    deliv.completed
                                      ? 'line-through text-[#5E635C]'
                                      : 'text-[#1E221F] hover:text-[#2D4A3E]'
                                  }`}
                                >
                                  {deliv.title}
                                </p>
                                {deliv.dueDate ? (
                                  <p className="text-[11px] text-[#5E635C] tabular-nums-mono inline-flex items-center gap-1 mt-0.5">
                                    <Calendar className="w-3 h-3" aria-hidden="true" />
                                    Due {deliv.dueDate}
                                  </p>
                                ) : null}
                              </button>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => void handleMoveDeliverable(index, -1)}
                                disabled={index === 0}
                                aria-label={`Move "${deliv.title}" up`}
                                title="Move up"
                                className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] disabled:opacity-30 disabled:pointer-events-none rounded-md"
                              >
                                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMoveDeliverable(index, 1)}
                                disabled={index === selectedProject.deliverables.length - 1}
                                aria-label={`Move "${deliv.title}" down`}
                                title="Move down"
                                className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] disabled:opacity-30 disabled:pointer-events-none rounded-md"
                              >
                                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditDeliverable(deliv)}
                                aria-label={`Edit "${deliv.title}"`}
                                title="Edit deliverable"
                                className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteDeliverable(deliv.id)}
                                aria-label={`Delete "${deliv.title}"`}
                                title="Delete deliverable"
                                className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#FDF2F2] rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}

                  {selectedProject.deliverables.length === 0 ? (
                    <p className="text-sm text-[#5E635C] py-2">
                      Break this project into concrete deliverables or milestones below.
                    </p>
                  ) : null}
                </div>

                {/* Add Deliverable Form */}
                <form
                  onSubmit={(e) => void handleAddDeliverable(e)}
                  className="flex flex-wrap items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    aria-label="New deliverable title"
                    maxLength={200}
                    value={newDeliverableTitle}
                    onChange={(e) => setNewDeliverableTitle(e.target.value)}
                    disabled={
                      selectedProject.deliverables.length >= LIMITS.MAX_PROJECT_DELIVERABLES
                    }
                    placeholder={
                      selectedProject.deliverables.length >= LIMITS.MAX_PROJECT_DELIVERABLES
                        ? `Limit of ${LIMITS.MAX_PROJECT_DELIVERABLES} deliverables reached`
                        : 'Add deliverable or milestone…'
                    }
                    className="flex-1 min-w-[200px] px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] disabled:opacity-60"
                  />
                  <input
                    type="date"
                    aria-label="Deliverable due date"
                    value={newDeliverableDueDate}
                    onChange={(e) => setNewDeliverableDueDate(e.target.value)}
                    disabled={
                      selectedProject.deliverables.length >= LIMITS.MAX_PROJECT_DELIVERABLES
                    }
                    className="px-2.5 py-2 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg tabular-nums-mono focus:outline-none focus:border-[#2D4A3E] disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={
                      !newDeliverableTitle.trim() ||
                      selectedProject.deliverables.length >= LIMITS.MAX_PROJECT_DELIVERABLES
                    }
                    className="px-4 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] disabled:opacity-50 rounded-lg whitespace-nowrap transition-colors"
                  >
                    Add Deliverable
                  </button>
                </form>
              </div>

              <LotusDivider />

              {/* Section 2: Project Task Queue */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#5E635C] uppercase tracking-wider">
                    Project Task Queue
                  </h3>
                  <span className="text-xs text-[#5E635C] tabular-nums-mono">
                    {projectTasks.filter((t) => t.status === 'todo').length} open ·{' '}
                    {projectTasks.filter((t) => t.status === 'done').length} done
                  </span>
                </div>

                {/* Quick-add Project Task */}
                <form
                  onSubmit={(e) => void handleAddProjectTask(e)}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    aria-label="New project task title"
                    maxLength={LIMITS.TASK_TITLE_MAX}
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={`Add task to ${selectedProject.title}…`}
                    className="flex-1 min-w-[200px] px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  />
                  <input
                    type="date"
                    aria-label="Task due date"
                    value={newTaskDueDate}
                    onChange={(e) => setNewTaskDueDate(e.target.value)}
                    className="px-2.5 py-2 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg tabular-nums-mono focus:outline-none focus:border-[#2D4A3E]"
                  />
                  <button
                    type="submit"
                    disabled={isAddingTask || !newTaskTitle.trim()}
                    className="inline-flex items-center gap-1 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] disabled:opacity-50 active:scale-[0.96] rounded-lg whitespace-nowrap transition-[background-color,transform,opacity]"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Task
                  </button>
                </form>

                <div className="divide-y divide-[#EFEAE0]">
                  {projectTasks.map((task) => {
                    const isPinnedSankalpa = sankalpaSet.has(task.id);
                    return (
                      <div
                        key={task.id}
                        className="py-2.5 flex items-center justify-between gap-3 group"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => void onToggleTask(task)}
                            aria-label={
                              task.status === 'done'
                                ? `Reopen task "${task.title}"`
                                : `Complete task "${task.title}"`
                            }
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              task.status === 'done'
                                ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                                : 'border-[#C5BDB0] hover:border-[#2D4A3E]'
                            }`}
                          >
                            {task.status === 'done' ? (
                              <Check className="w-3 h-3" aria-hidden="true" />
                            ) : null}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p
                                className={`text-sm leading-snug ${
                                  task.status === 'done'
                                    ? 'line-through text-[#5E635C]'
                                    : 'text-[#1E221F]'
                                }`}
                              >
                                {task.title}
                              </p>
                              {isPinnedSankalpa ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded bg-[#F6E9E4] text-[#A84B2F]">
                                  Sankalpa
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5E635C] tabular-nums-mono mt-0.5">
                              <span className="capitalize">{task.horizon}</span>
                              {task.dueDate ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Due {task.dueDate}</span>
                                </>
                              ) : null}
                              {task.focusMinutesLogged > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" aria-hidden="true" />
                                    {task.focusMinutesLogged}m
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void onToggleSankalpa(task.id)}
                          aria-pressed={isPinnedSankalpa}
                          aria-label={
                            isPinnedSankalpa
                              ? `Unpin "${task.title}" from Today's Sankalpas`
                              : `Pin "${task.title}" as Today's Sankalpa`
                          }
                          title={
                            isPinnedSankalpa
                              ? 'Unpin from Sankalpas'
                              : 'Pin as Sankalpa (max 3)'
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 ${
                            isPinnedSankalpa
                              ? 'text-[#A84B2F] bg-[#F6E9E4] hover:bg-[#EED8D0]'
                              : 'text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#EFEAE0]'
                          }`}
                        >
                          {isPinnedSankalpa ? (
                            <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span className="hidden sm:inline">
                            {isPinnedSankalpa ? 'Unpin' : 'Pin Sankalpa'}
                          </span>
                        </button>
                      </div>
                    );
                  })}

                  {projectTasks.length === 0 ? (
                    <p className="text-sm text-[#5E635C] py-3">
                      No tasks queued for this project yet. Add an execution step above or pin one straight to Today&apos;s Sankalpas.
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Section 3: Connected Notes (Ventures & Work & Meetings) */}
              <div className="pt-5 border-t border-[#EFEAE0]">
                <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold text-[#1E221F] uppercase tracking-wider">
                        Connected Notes ({projectNotes.length})
                      </h3>
                      <p className="text-xs text-[#5E635C]">
                        Keep architecture specs (<span className="font-medium text-[#1E221F]">Ventures &amp; Work</span>) and call logs (<span className="font-medium text-[#1E221F]">Meetings</span>) attached to this project.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleStartQuickNote('Ventures & Work')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Spec Note
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartQuickNote('Meetings')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#A84B2F] bg-[#F6E9E4] hover:bg-[#EED8D0] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Meeting Note
                      </button>

                      {unlinkedNotes.length > 0 ? (
                        <select
                          value=""
                          aria-label="Link existing unlinked note to project"
                          onChange={(e) => {
                            const noteId = e.target.value;
                            if (noteId) {
                              void onLinkNoteToProject(noteId, selectedProject.id);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg max-w-[210px]"
                        >
                          <option value="">+ Link Existing Note…</option>
                          {unlinkedNotes.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.title} ({n.collection})
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  </div>

                  {/* Quick Create Note Inline Strip */}
                  <AnimatePresence initial={false}>
                    {pendingNoteCollection ? (
                      <motion.form
                        key="quick-note-form"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: ARANYA_EASE }}
                        onSubmit={(e) => void handleCreateQuickNoteSubmit(e)}
                        className="bg-[#FFFDF9] border border-[#2D4A3E]/40 rounded-lg p-3 flex flex-wrap items-center gap-2"
                      >
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#EFEAE0] text-[#1E221F] shrink-0">
                          {pendingNoteCollection}
                        </span>
                        <input
                          ref={noteTitleInputRef}
                          type="text"
                          required
                          maxLength={LIMITS.NOTE_TITLE_MAX}
                          aria-label={`Title for new ${pendingNoteCollection} note`}
                          value={newNoteTitle}
                          onChange={(e) => setNewNoteTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setPendingNoteCollection(null);
                              setNewNoteTitle('');
                            }
                          }}
                          placeholder={`Enter ${pendingNoteCollection} note title…`}
                          className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-md focus:outline-none focus:border-[#2D4A3E]"
                        />
                        <button
                          type="submit"
                          disabled={isCreatingNote || !newNoteTitle.trim()}
                          className="px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] disabled:opacity-50 rounded-md whitespace-nowrap"
                        >
                          {isCreatingNote ? 'Creating…' : 'Create Note'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingNoteCollection(null);
                            setNewNoteTitle('');
                          }}
                          className="px-2 py-1.5 text-xs text-[#5E635C] hover:text-[#1E221F]"
                        >
                          Cancel
                        </button>
                      </motion.form>
                    ) : null}
                  </AnimatePresence>

                  {/* Connected Notes Grid */}
                  {projectNotes.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {projectNotes.map((note) => {
                        const words = note.content.trim()
                          ? note.content.trim().split(/\s+/).length
                          : 0;
                        return (
                          <div
                            key={note.id}
                            className="group bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenNote(note.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <p className="text-xs font-medium text-[#1E221F] group-hover:text-[#2D4A3E] truncate inline-flex items-center gap-1.5 max-w-full">
                                <FileText
                                  className="w-3.5 h-3.5 text-[#A84B2F] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{note.title}</span>
                                <ArrowUpRight
                                  className="w-3 h-3 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity"
                                  aria-hidden="true"
                                />
                              </p>
                              <p className="text-[11px] text-[#5E635C] tabular-nums-mono mt-0.5 truncate">
                                {note.collection} · {words.toLocaleString()} words
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => void onUnlinkNoteFromProject(note.id)}
                              title="Unlink note from project"
                              aria-label={`Unlink "${note.title}" from project`}
                              className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#FDF2F2] rounded opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[#5E635C]">
                      No notes connected yet. Create a quick <strong>+ Spec Note</strong> or{' '}
                      <strong>+ Meeting Note</strong>, or link an existing note from the dropdown above.
                    </p>
                  )}
                </div>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
