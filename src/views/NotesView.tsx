import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RichMarkdown } from '../components/RichMarkdown';
import {
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Columns2,
  Compass,
  Download,
  Eye,
  FolderOpen,
  GraduationCap,
  HardDrive,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ACTIVE_NOTE_COLLECTIONS,
  type CourseItem,
  type DriveAttachment,
  type DriveFileItem,
  type GoalItem,
  type LifeLesson,
  type NoteCollection,
  type NoteItem,
  type ProjectItem,
  type SrsCardItem,
  type StudyAttemptSummary,
  type StudyDeckItem,
} from '../types/aranya';
import { planOperatingPrinciplesMigration } from '../lib/principlesMigration';
import {
  exportDriveDocContent,
  extractNoteFromFile,
  formatNoteEquations,
  listDriveFolderFiles,
  searchDriveFiles,
} from '../lib/api';
import { runWithConcurrency } from '../lib/concurrency';
import type { CreateNoteInput } from '../lib/firestore';
import { ARANYA_EASE, ARANYA_SPRING } from '../components/MotionPrimitives';
import { ManuscriptSpine, type ParsedHeading } from '../components/dynamics/ManuscriptSpine';
import { FolioReferencePane } from '../components/dynamics/FolioReferencePane';
import {
  detectSlashCommandTrigger,
  NoteActionHarvester,
  SLASH_TEMPLATES,
  SlashCommandRibbon,
  stampNoteActionsCompleted,
  type SlashTemplateItem,
  type SlashTrigger,
  type UncheckedNoteAction,
} from '../components/dynamics/NoteActionHarvester';
import {
  ActiveRecallSessionModal,
  type ActiveRecallMethodId,
} from '../components/dynamics/ActiveRecallSessionModal';
import {
  loadNotesViewPrefs,
  resolveNoteFolioMode,
  saveNotesViewPrefs,
  sortNotesByRecency,
  type FolioMode,
} from '../lib/notesPersistence';

interface NotesViewProps {
  userId?: string;
  showDevanagari: boolean;
  notes: NoteItem[];
  courses: CourseItem[];
  goals: GoalItem[];
  lifeLessons?: LifeLesson[];
  projects?: ProjectItem[];
  studyDecks?: StudyDeckItem[];
  driveFiles: DriveFileItem[];
  googleConnected: boolean;
  focusedNoteId?: string | null;
  onConsumeFocusedNoteId?: () => void;
  onCreateNote: (input: {
    title: string;
    collection: NoteCollection;
    content?: string;
    linkedCourseId?: string;
    linkedModuleId?: string;
    linkedProjectId?: string;
  }) => Promise<string>;
  onCreateNotesBatch: (inputs: CreateNoteInput[]) => Promise<string[]>;
  onUpdateNote: (
    noteId: string,
    patch: Partial<
      Pick<
        NoteItem,
        | 'title'
        | 'content'
        | 'collection'
        | 'linkedCourseId'
        | 'linkedModuleId'
        | 'linkedGoalId'
        | 'linkedLessonId'
        | 'linkedProjectId'
        | 'driveAttachments'
      >
    >
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onLogCourseStudyMinutes?: (courseId: string, minutes: number) => Promise<void>;
  onUpsertStudyDeck?: (input: {
    deckId?: string;
    title: string;
    courseId?: string;
    moduleId?: string;
    primaryNoteId?: string;
    cards: SrsCardItem[];
    recentAttempts?: StudyAttemptSummary[];
  }) => Promise<string | void>;
  onRecordStudyAttempt?: (input: {
    deckId?: string;
    title?: string;
    courseId?: string;
    moduleId?: string;
    primaryNoteId?: string;
    attempt: StudyAttemptSummary;
    updatedCards?: SrsCardItem[];
  }) => Promise<string | void>;
  onMigrateOperatingPrinciples?: () => Promise<void>;
  onPromoteActionToTask: (params: { title: string; note: NoteItem }) => Promise<void>;
  onDistillToLesson: (params: { insight: string; note: NoteItem }) => Promise<void>;
  onOpenNoteInNotebook: (
    note: NoteItem,
    liveTitle: string,
    liveContent: string
  ) => Promise<void>;
  onOpenCourseNotebook?: (course: CourseItem) => Promise<void>;
  onNavigateToCourseInStudy?: (courseId: string) => void;
}

export function NotesView({
  userId,
  showDevanagari,
  notes,
  courses,
  goals,
  projects = [],
  studyDecks,
  driveFiles,
  googleConnected,
  focusedNoteId,
  onConsumeFocusedNoteId,
  onCreateNote,
  onCreateNotesBatch,
  onUpdateNote,
  onDeleteNote,
  onLogCourseStudyMinutes,
  onUpsertStudyDeck,
  onRecordStudyAttempt,
  onMigrateOperatingPrinciples,
  onPromoteActionToTask,
  onDistillToLesson,
  onOpenNoteInNotebook,
  onOpenCourseNotebook,
  onNavigateToCourseInStudy,
}: NotesViewProps) {
  const initialPrefs = useMemo(() => loadNotesViewPrefs(userId), [userId]);
  const sortedNotes = useMemo(() => sortNotesByRecency(notes), [notes]);

  const [collectionFilter, setCollectionFilter] = useState<NoteCollection | 'All'>(
    initialPrefs.collectionFilter
  );
  const [courseFilterId, setCourseFilterId] = useState<string>(initialPrefs.courseFilterId);
  const [perNoteModes, setPerNoteModes] = useState<Record<string, FolioMode>>(
    initialPrefs.perNoteMode
  );
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPrefs.selectedNoteId || sortedNotes[0]?.id || null
  );
  const [folioMode, setFolioMode] = useState<FolioMode>(() => {
    const initialTarget =
      sortedNotes.find((n) => n.id === initialPrefs.selectedNoteId) || sortedNotes[0] || null;
    return resolveNoteFolioMode(initialTarget, initialPrefs.perNoteMode);
  });
  const [referenceNoteId, setReferenceNoteId] = useState<string | null>(null);
  const [showDriveDrawer, setShowDriveDrawer] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const [importingDriveId, setImportingDriveId] = useState<string | null>(null);
  const [driveSearchQuery, setDriveSearchQuery] = useState('');
  const [driveSearchResults, setDriveSearchResults] = useState<DriveFileItem[] | null>(null);
  const [activeFolderName, setActiveFolderName] = useState<string | null>(null);
  const [searchingDrive, setSearchingDrive] = useState(false);
  const [selectedDriveIds, setSelectedDriveIds] = useState<string[]>([]);
  const [batchImportingDrive, setBatchImportingDrive] = useState(false);
  const [driveImportProgress, setDriveImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [formattingMath, setFormattingMath] = useState(false);
  const [migratingPrinciples, setMigratingPrinciples] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [sidebarHiddenForSplit, setSidebarHiddenForSplit] = useState(false);
  const [studySession, setStudySession] = useState<{
    open: boolean;
    method: ActiveRecallMethodId;
  }>({ open: false, method: 'blurting' });
  const [selectedText, setSelectedText] = useState('');
  const [slashTrigger, setSlashTrigger] = useState<SlashTrigger | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  // Local editor draft state for instant typing + debounced Firestore sync
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const debounceRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ noteId: string; title: string; content: string } | null>(null);
  const onUpdateNoteRef = useRef(onUpdateNote);
  onUpdateNoteRef.current = onUpdateNote;
  const perNoteModesRef = useRef(perNoteModes);
  perNoteModesRef.current = perNoteModes;
  const hydratedNoteIdRef = useRef<string | null>(null);

  const courseById = useMemo(
    () => new Map(courses.map((c) => [c.id, c])),
    [courses]
  );

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const legacyPrinciplesSummary = useMemo(() => {
    const plan = planOperatingPrinciplesMigration(notes);
    let directToViveka = 0;
    let refileToEssays = 0;
    for (const item of plan) {
      if (item.action === 'delete-after-lesson') {
        directToViveka++;
      } else {
        refileToEssays++;
      }
    }
    return {
      total: plan.length,
      directToViveka,
      refileToEssays,
    };
  }, [notes]);

  const validCourseFilterId = useMemo(
    () => (courseFilterId && courseById.has(courseFilterId) ? courseFilterId : ''),
    [courseFilterId, courseById]
  );

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedNotes
      .filter((n) => collectionFilter === 'All' || n.collection === collectionFilter)
      .filter((n) => !validCourseFilterId || n.linkedCourseId === validCourseFilterId)
      .filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q)
      );
  }, [sortedNotes, collectionFilter, validCourseFilterId, search]);

  const activeNote = useMemo(
    () =>
      (selectedId ? filteredNotes.find((n) => n.id === selectedId) : null) ||
      (selectedId && !validCourseFilterId && collectionFilter === 'All'
        ? sortedNotes.find((n) => n.id === selectedId)
        : null) ||
      filteredNotes[0] ||
      null,
    [sortedNotes, selectedId, filteredNotes, validCourseFilterId, collectionFilter]
  );

  const activeLinkedCourse = useMemo(
    () =>
      activeNote?.linkedCourseId
        ? courses.find((c) => c.id === activeNote.linkedCourseId) || null
        : null,
    [activeNote?.linkedCourseId, courses]
  );

  const referenceNote = useMemo(() => {
    if (!referenceNoteId || referenceNoteId === activeNote?.id) return null;
    return sortedNotes.find((n) => n.id === referenceNoteId) || null;
  }, [sortedNotes, referenceNoteId, activeNote?.id]);

  const setModeForNote = useCallback((nextMode: FolioMode, noteId?: string | null) => {
    setFolioMode(nextMode);
    if (noteId) {
      setPerNoteModes((prev) => {
        if (prev[noteId] === nextMode) return prev;
        const next = { ...prev, [noteId]: nextMode };
        perNoteModesRef.current = next;
        return next;
      });
    }
  }, []);

  const flushPendingAutosave = useCallback(async () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    try {
      await onUpdateNoteRef.current(pending.noteId, {
        title: pending.title.trim() || 'Untitled Note',
        content: pending.content,
      });
    } catch (err) {
      console.error('Failed to flush note autosave:', err);
    } finally {
      setSaveState('saved');
    }
  }, []);

  // Flush any debounced note edits before refresh, tab hide, or view unmount
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingAutosave();
      }
    };
    const onUnload = () => {
      void flushPendingAutosave();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
      void flushPendingAutosave();
    };
  }, [flushPendingAutosave]);

  // Honor external jump-to-note navigation (e.g. clicking a Course Source in Study & Wisdom)
  useEffect(() => {
    if (!focusedNoteId) return;
    const target = sortedNotes.find((n) => n.id === focusedNoteId);
    if (!target) return;
    void flushPendingAutosave();
    setCollectionFilter('All');
    setCourseFilterId('');
    setSelectedId(target.id);
    setModeForNote(resolveNoteFolioMode(target, perNoteModesRef.current), target.id);
    onConsumeFocusedNoteId?.();
  }, [focusedNoteId, sortedNotes, flushPendingAutosave, setModeForNote, onConsumeFocusedNoteId]);

  // Persist active note selection, filters, and per-note formatted read/write/split mode across refreshes
  useEffect(() => {
    saveNotesViewPrefs(userId, {
      selectedNoteId: activeNote?.id ?? selectedId,
      collectionFilter,
      courseFilterId,
      perNoteMode: perNoteModes,
    });
  }, [userId, activeNote?.id, selectedId, collectionFilter, courseFilterId, perNoteModes]);

  // Hydrate draft & formatted FolioMode when switching notes, and sync external Firestore updates cleanly
  useEffect(() => {
    if (!activeNote) {
      hydratedNoteIdRef.current = null;
      return;
    }
    if (hydratedNoteIdRef.current !== activeNote.id) {
      hydratedNoteIdRef.current = activeNote.id;
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setFolioMode(resolveNoteFolioMode(activeNote, perNoteModesRef.current));
      setSaveState('saved');
      setSelectedText('');
      setSlashTrigger(null);
      return;
    }

    // Same note ID: absorb remote/server Firestore updates only when no local edit is pending
    if (pendingSaveRef.current?.noteId !== activeNote.id && !formattingMath) {
      setDraftTitle((prev) => (prev === activeNote.title ? prev : activeNote.title));
      setDraftContent((prev) => (prev === activeNote.content ? prev : activeNote.content));
    }
  }, [activeNote, formattingMath]);

  const handleSelectNote = (noteId: string) => {
    if (noteId === activeNote?.id) return;
    void flushPendingAutosave();
    setSelectedId(noteId);
    const nextNote = sortedNotes.find((n) => n.id === noteId);
    if (nextNote) {
      setFolioMode(resolveNoteFolioMode(nextNote, perNoteModesRef.current));
    }
  };

  const scheduleAutosave = (noteId: string, nextTitle: string, nextContent: string) => {
    setSaveState('saving');
    pendingSaveRef.current = { noteId, title: nextTitle, content: nextContent };
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      const pending = pendingSaveRef.current;
      if (pending && pending.noteId === noteId) {
        pendingSaveRef.current = null;
      }
      void onUpdateNote(noteId, {
        title: nextTitle.trim() || 'Untitled Note',
        content: nextContent,
      })
        .catch((err) => {
          setUploadError(
            err instanceof Error ? err.message : 'Failed to save note changes to cloud.'
          );
        })
        .finally(() => setSaveState('saved'));
    }, 650);
  };

  const handleNewNote = async () => {
    await flushPendingAutosave();
    const col: NoteCollection =
      collectionFilter === 'All' || collectionFilter === 'Operating Principles'
        ? 'Course Notes'
        : collectionFilter;
    const id = await onCreateNote({
      title: 'Untitled Note',
      collection: col,
      content: '',
      linkedCourseId: validCourseFilterId || undefined,
    });
    setSelectedId(id);
    setModeForNote('write', id);
  };

  const handleMigratePrinciples = async () => {
    if (!onMigrateOperatingPrinciples || migratingPrinciples) return;
    setMigratingPrinciples(true);
    setUploadError(null);
    try {
      await flushPendingAutosave();
      await onMigrateOperatingPrinciples();
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to migrate Operating Principles notes.'
      );
    } finally {
      setMigratingPrinciples(false);
    }
  };

  const handleFormatNoteEquations = async () => {
    if (!activeNote || !draftContent.trim() || formattingMath) return;
    // Cancel any pending raw-content debounce so it cannot overwrite formatted equations
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingSaveRef.current = null;

    const targetNoteId = activeNote.id;
    const sourceContent = draftContent;
    const sourceTitle = draftTitle.trim() || 'Untitled Note';

    setFormattingMath(true);
    setUploadError(null);
    setSaveState('saving');
    try {
      const result = await formatNoteEquations(sourceContent);
      setDraftContent(result.content);
      await onUpdateNote(targetNoteId, {
        title: sourceTitle,
        content: result.content,
      });
      setModeForNote('read', targetNoteId);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not format equations in note.');
    } finally {
      setSaveState('saved');
      setFormattingMath(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploadingFiles(true);
    setImportProgress({ done: 0, total: files.length });
    setUploadError(null);
    const col: NoteCollection =
      collectionFilter === 'All' || collectionFilter === 'Operating Principles'
        ? 'Course Notes'
        : collectionFilter;

    try {
      const results = await runWithConcurrency(
        files,
        4,
        async (file): Promise<CreateNoteInput> => {
          const lower = file.name.toLowerCase();
          const isPlainText =
            file.type.startsWith('text/') ||
            lower.endsWith('.md') ||
            lower.endsWith('.txt') ||
            lower.endsWith('.csv') ||
            lower.endsWith('.json');

          if (isPlainText) {
            return {
              title: file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Note',
              collection: col,
              content: (await file.text()).slice(0, 48000),
              linkedCourseId: validCourseFilterId || undefined,
            };
          }

          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          const base64Data = btoa(binary);
          const extracted = await extractNoteFromFile({
            filename: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64Data,
          });
          return {
            title: extracted.title,
            collection: col,
            content: extracted.content,
            linkedCourseId: validCourseFilterId || undefined,
          };
        },
        (done, total) => setImportProgress({ done, total })
      );

      const preparedNotes: CreateNoteInput[] = [];
      const failedNames: string[] = [];
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          preparedNotes.push(res.value);
        } else {
          failedNames.push(files[idx].name);
        }
      });

      if (preparedNotes.length > 0) {
        await flushPendingAutosave();
        const createdIds = await onCreateNotesBatch(preparedNotes);
        setPerNoteModes((prev) => {
          const next = { ...prev };
          for (const cid of createdIds) next[cid] = 'read';
          perNoteModesRef.current = next;
          return next;
        });
        const lastId = createdIds[createdIds.length - 1];
        if (lastId) {
          setSelectedId(lastId);
          setFolioMode('read');
        }
      }

      if (failedNames.length > 0) {
        setUploadError(
          `Imported ${preparedNotes.length} of ${files.length} files. Failed: ${failedNames.join(', ')}`
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload note files.');
    } finally {
      setUploadingFiles(false);
      setImportProgress(null);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const handleImportDriveAsNote = async (file: DriveFileItem) => {
    setImportingDriveId(file.id);
    setUploadError(null);
    const col: NoteCollection =
      collectionFilter === 'All' || collectionFilter === 'Operating Principles'
        ? 'Course Notes'
        : collectionFilter;
    try {
      await flushPendingAutosave();
      const exported = await exportDriveDocContent(file.id);
      const id = await onCreateNote({
        title: exported.title || file.name,
        collection: col,
        content: exported.content,
        linkedCourseId: validCourseFilterId || undefined,
      });
      setSelectedId(id);
      setModeForNote('read', id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not import Google Drive doc.');
    } finally {
      setImportingDriveId(null);
    }
  };

  const visibleDriveFiles = driveSearchResults ?? driveFiles;

  const handleSearchDrive = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setActiveFolderName(null);
    if (!driveSearchQuery.trim()) {
      setDriveSearchResults(null);
      setSelectedDriveIds([]);
      return;
    }
    setSearchingDrive(true);
    setUploadError(null);
    try {
      const files = await searchDriveFiles(driveSearchQuery);
      setDriveSearchResults(files);
      setSelectedDriveIds([]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not search Google Drive.');
    } finally {
      setSearchingDrive(false);
    }
  };

  const handleOpenDriveFolder = async (folder: DriveFileItem) => {
    setSearchingDrive(true);
    setUploadError(null);
    try {
      const files = await listDriveFolderFiles(folder.id);
      setDriveSearchResults(files);
      setActiveFolderName(folder.name);
      setSelectedDriveIds([]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not open Google Drive folder.');
    } finally {
      setSearchingDrive(false);
    }
  };

  const handleBatchImportDrive = async () => {
    const targets = visibleDriveFiles.filter((f) => selectedDriveIds.includes(f.id));
    if (targets.length === 0) return;
    setBatchImportingDrive(true);
    setDriveImportProgress({ done: 0, total: targets.length });
    setUploadError(null);
    const col: NoteCollection =
      collectionFilter === 'All' || collectionFilter === 'Operating Principles'
        ? 'Course Notes'
        : collectionFilter;

    try {
      const results = await runWithConcurrency(
        targets,
        4,
        async (file): Promise<CreateNoteInput> => {
          const exported = await exportDriveDocContent(file.id);
          return {
            title: exported.title || file.name,
            collection: col,
            content: exported.content,
            linkedCourseId: validCourseFilterId || undefined,
          };
        },
        (done, total) => setDriveImportProgress({ done, total })
      );

      const preparedNotes: CreateNoteInput[] = [];
      const failedNames: string[] = [];
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          preparedNotes.push(res.value);
        } else {
          failedNames.push(targets[idx].name);
        }
      });

      if (preparedNotes.length > 0) {
        await flushPendingAutosave();
        const createdIds = await onCreateNotesBatch(preparedNotes);
        setPerNoteModes((prev) => {
          const next = { ...prev };
          for (const cid of createdIds) next[cid] = 'read';
          perNoteModesRef.current = next;
          return next;
        });
        const lastId = createdIds[createdIds.length - 1];
        if (lastId) {
          setSelectedId(lastId);
          setFolioMode('read');
        }
      }

      setSelectedDriveIds([]);
      if (failedNames.length > 0) {
        setUploadError(
          `Imported ${preparedNotes.length} of ${targets.length} Drive files. Failed: ${failedNames.join(', ')}`
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Batch Drive import failed.');
    } finally {
      setBatchImportingDrive(false);
      setDriveImportProgress(null);
    }
  };

  const handleAttachDriveFile = async (file: DriveFileItem) => {
    if (!activeNote) return;
    if (activeNote.driveAttachments.some((a) => a.id === file.id)) return;
    const next: DriveAttachment[] = [
      ...activeNote.driveAttachments,
      {
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        webViewLink: file.webViewLink,
        modifiedTime: file.modifiedTime,
      },
    ];
    await onUpdateNote(activeNote.id, { driveAttachments: next });
  };

  const handleRemoveDriveAttachment = async (fileId: string) => {
    if (!activeNote) return;
    const next = activeNote.driveAttachments.filter((a) => a.id !== fileId);
    await onUpdateNote(activeNote.id, { driveAttachments: next });
  };

  const wordCount = useMemo(() => {
    const trimmed = draftContent.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [draftContent]);

  const applySlashTemplate = (tpl: SlashTemplateItem) => {
    if (!activeNote || !slashTrigger) return;
    const before = draftContent.slice(0, slashTrigger.lineStart);
    const after = draftContent.slice(slashTrigger.cursorEnd);
    const nextContent = `${before}${tpl.snippet}${after}`;
    setDraftContent(nextContent);
    setSlashTrigger(null);
    scheduleAutosave(activeNote.id, draftTitle, nextContent);

    const nextCursor =
      before.length + tpl.snippet.length - (tpl.cursorOffsetFromEnd || 0);
    window.setTimeout(() => {
      const ta = editorTextareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(nextCursor, nextCursor);
      }
    }, 20);
  };

  const handleInsertQuoteFromReference = (markdownQuote: string) => {
    if (!activeNote) return;
    const ta = editorTextareaRef.current;
    const insertPos = ta ? ta.selectionStart ?? draftContent.length : draftContent.length;
    const before = draftContent.slice(0, insertPos);
    const after = draftContent.slice(insertPos);
    const nextContent = `${before}${markdownQuote}${after}`;
    setDraftContent(nextContent);
    if (folioMode === 'read') {
      setFolioMode('split');
    }
    scheduleAutosave(activeNote.id, draftTitle, nextContent);
  };

  const handlePromoteLinesToTasks = async (items: UncheckedNoteAction[]) => {
    if (!activeNote || items.length === 0) return;
    for (const item of items) {
      await onPromoteActionToTask({ title: item.text, note: activeNote });
    }
    const stamped = stampNoteActionsCompleted(
      draftContent,
      items.map((i) => i.lineIndex)
    );
    setDraftContent(stamped);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    setSaveState('saving');
    await onUpdateNote(activeNote.id, {
      title: draftTitle.trim() || 'Untitled Note',
      content: stamped,
    });
    setSaveState('saved');
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Personal Knowledge & Writing Library</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">लेखन</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">Notes</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            accept=".md,.txt,.csv,.json,.pdf,.docx,.html,text/plain,text/markdown,application/pdf"
            onChange={(e) => void handleUploadFiles(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingFiles}
            onClick={() => uploadInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F] hover:bg-[#EFEAE0] transition-colors whitespace-nowrap disabled:opacity-60"
          >
            {uploadingFiles ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {uploadingFiles && importProgress
              ? `Importing ${importProgress.done}/${importProgress.total}...`
              : uploadingFiles
                ? 'Importing...'
                : 'Upload Note'}
          </button>
          {notes.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (referenceNote) {
                  setReferenceNoteId(null);
                  setSidebarHiddenForSplit(false);
                } else {
                  const candidate = notes.find((n) => n.id !== activeNote?.id);
                  if (candidate) {
                    setReferenceNoteId(candidate.id);
                    setSidebarHiddenForSplit(true);
                  }
                }
              }}
              title="Open a second note side-by-side across the full 12-column folio desk"
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                referenceNote
                  ? 'bg-[#F6E9E4] border-[#A84B2F] text-[#A84B2F]'
                  : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F] hover:bg-[#EFEAE0]'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5" />
              {referenceNote ? 'Close Split Reference' : 'Split Reference Folio'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDriveDrawer((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              showDriveDrawer
                ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F] hover:bg-[#EFEAE0]'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            Google Drive ({driveFiles.length})
          </button>
          <button
            type="button"
            onClick={() => void handleNewNote()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Note
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-lg flex items-center justify-between">
          <span>{uploadError}</span>
          <button type="button" onClick={() => setUploadError(null)} className="hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Legacy Operating Principles Migration Banner */}
      {legacyPrinciplesSummary.total > 0 && !zenMode && (
        <section
          aria-label="Operating Principles migration notice"
          className="bg-[#FAF7F0] border border-[#E2DBD0] rounded-2xl px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-[0_2px_10px_rgba(30,34,31,0.03)]"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#2D4A3E]">
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {legacyPrinciplesSummary.total} legacy{' '}
                {legacyPrinciplesSummary.total === 1 ? 'note' : 'notes'} in{' '}
                <span className="text-[#1E221F]">Operating Principles</span>
              </span>
            </div>
            <p className="text-xs text-[#5E635C] leading-relaxed text-pretty tabular-nums">
              Operating Principles now live in Viveka Life Lessons for spaced revisit.{' '}
              {legacyPrinciplesSummary.directToViveka > 0 && (
                <span>
                  <strong className="text-[#1E221F] font-medium">
                    {legacyPrinciplesSummary.directToViveka}
                  </strong>{' '}
                  (&le; 15k chars) will move directly to Viveka
                  {legacyPrinciplesSummary.refileToEssays > 0 ? ', and ' : '.'}
                </span>
              )}
              {legacyPrinciplesSummary.refileToEssays > 0 && (
                <span>
                  <strong className="text-[#1E221F] font-medium">
                    {legacyPrinciplesSummary.refileToEssays}
                  </strong>{' '}
                  (&gt; 15k chars) will be re-filed to{' '}
                  <strong className="text-[#1E221F] font-medium">Essays &amp; Drafts</strong> with
                  a linked Viveka summary.
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={!onMigrateOperatingPrinciples || migratingPrinciples}
            onClick={() => void handleMigratePrinciples()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-xl transition-[background-color,transform] whitespace-nowrap shrink-0 disabled:opacity-55"
          >
            {migratingPrinciples ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowRight className="w-3.5 h-3.5" />
            )}
            {migratingPrinciples ? 'Migrating...' : 'Migrate to Viveka Life Lessons'}
          </button>
        </section>
      )}

      {/* Collection Tabs & Course Denotation Filter */}
      {!zenMode && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', ...ACTIVE_NOTE_COLLECTIONS] as (NoteCollection | 'All')[]).map((col) => (
            <button
              key={col}
              type="button"
              onClick={() => setCollectionFilter(col)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                collectionFilter === col
                  ? 'bg-[#2D4A3E] text-[#FFFDF9]'
                  : 'bg-[#EFEAE0] text-[#5E635C] hover:text-[#1E221F]'
              }`}
            >
              {col}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {courses.length > 0 && (
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="notes-course-filter" className="text-xs text-[#5E635C] whitespace-nowrap">
                Course:
              </label>
              <select
                id="notes-course-filter"
                value={validCourseFilterId}
                onChange={(e) => setCourseFilterId(e.target.value)}
                title="Filter notes by course — uploads and imports while filtered auto-connect to that course's sources & notebook"
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  validCourseFilterId
                    ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                    : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F]'
                }`}
              >
                <option value="">All Courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code ? `${c.code} · ${c.title}` : c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(referenceNote || sidebarHiddenForSplit) && (
            <button
              type="button"
              onClick={() => setSidebarHiddenForSplit((h) => !h)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
            >
              <PanelLeft className="w-3.5 h-3.5" />
              {sidebarHiddenForSplit ? 'Show Note Index' : 'Full-Width Folio'}
            </button>
          )}
        </div>
      </div>
      )}

      {/* Two-Pane Writing Workspace (+ optional Google Drive Reference Drawer) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Note Index (tucks away automatically in Split Reference Folio so both leaves span full width) */}
        {!zenMode && !sidebarHiddenForSplit && (
        <aside
          onDragOver={(e) => {
            e.preventDefault();
            if (!dragOverUpload) setDragOverUpload(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverUpload(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOverUpload(false);
            void handleUploadFiles(e.dataTransfer.files);
          }}
          className={`${
            referenceNote ? 'lg:col-span-3' : 'lg:col-span-4'
          } bg-[#FFFDF9] border rounded-xl p-4 space-y-3 transition-colors ${
            dragOverUpload ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20 bg-[#E5EFE9]/30' : 'border-[#E2DBD0]'
          }`}
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5E635C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search or drop .md / .txt / .pdf files..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>

          <div className="divide-y divide-[#EFEAE0] max-h-[560px] overflow-y-auto">
            {filteredNotes.map((n) => {
              const selected = activeNote?.id === n.id;
              const isPinnedRef = referenceNote?.id === n.id;
              const linkedCourse = n.linkedCourseId ? courseById.get(n.linkedCourseId) : undefined;
              const linkedProject = n.linkedProjectId
                ? projectById.get(n.linkedProjectId)
                : undefined;
              return (
                <div
                  key={n.id}
                  className={`group flex items-start justify-between gap-2 p-3 rounded-lg transition-colors ${
                    selected
                      ? 'bg-[#E5EFE9]/75'
                      : isPinnedRef
                        ? 'bg-[#F6E9E4]/60'
                        : 'hover:bg-[#F7F4EC]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectNote(n.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="text-sm font-medium text-[#1E221F] truncate">{n.title}</p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      {linkedCourse && (
                        <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#E5EFE9] text-[#2D4A3E] text-[10px] font-semibold">
                          {linkedCourse.code || linkedCourse.title}
                        </span>
                      )}
                      {linkedProject && (
                        <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#EFEAE0] text-[#5E635C] text-[10px] font-medium truncate max-w-[120px]">
                          {linkedProject.title}
                        </span>
                      )}
                      <span className="text-xs text-[#5E635C] truncate">
                        {n.collection}
                        {isPinnedRef ? ' · Reference Leaf' : ''}
                        {n.driveAttachments.length > 0
                          ? ` · ${n.driveAttachments.length} Drive doc`
                          : ''}
                      </span>
                    </div>
                    {n.content && (
                      <p className="text-xs text-[#5E635C]/85 mt-1 line-clamp-2">{n.content}</p>
                    )}
                  </button>

                  {!selected && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isPinnedRef) {
                          setReferenceNoteId(null);
                          setSidebarHiddenForSplit(false);
                        } else {
                          setReferenceNoteId(n.id);
                          setSidebarHiddenForSplit(true);
                        }
                      }}
                      title={
                        isPinnedRef
                          ? 'Unpin from Reference Leaf'
                          : 'Open side-by-side across full 12-column Reference Folio'
                      }
                      className={`p-1.5 rounded-md transition-opacity shrink-0 ${
                        isPinnedRef
                          ? 'text-[#A84B2F] bg-[#FFFDF9] opacity-100'
                          : 'text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#FFFDF9] opacity-0 group-hover:opacity-100 focus:opacity-100'
                      }`}
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {filteredNotes.length === 0 && (
              <div className="py-10 text-center space-y-2">
                <FolderOpen className="w-5 h-5 text-[#5E635C] mx-auto" />
                <p className="text-xs text-[#5E635C]">No notes in this collection yet.</p>
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Main Writing Folio Desk (supports Facing Reference Leaf + Active Draft across full 12 columns) */}
        <section
          className={`${
            zenMode
              ? referenceNote || folioMode === 'split'
                ? 'lg:col-span-12 max-w-6xl mx-auto w-full shadow-[0_12px_40px_rgba(30,34,31,0.06)]'
                : 'lg:col-span-12 max-w-4xl mx-auto w-full shadow-[0_12px_40px_rgba(30,34,31,0.06)]'
              : sidebarHiddenForSplit
                ? showDriveDrawer
                  ? 'lg:col-span-9'
                  : 'lg:col-span-12'
                : showDriveDrawer
                  ? referenceNote
                    ? 'lg:col-span-6'
                    : 'lg:col-span-5'
                  : referenceNote
                    ? 'lg:col-span-9'
                    : 'lg:col-span-8'
          } bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 md:p-8 space-y-5 min-h-[600px] flex flex-col transition-shadow`}
        >
          {!activeNote ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-16">
              <h2 className="font-editorial text-xl font-medium">Open a calm page</h2>
              <p className="text-sm text-[#5E635C] max-w-sm">
                Write course notes, essays, venture specs, or meeting notes in clean Markdown with live cloud autosave.
              </p>
              <button
                type="button"
                onClick={() => void handleNewNote()}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
              >
                Create First Note
              </button>
            </div>
          ) : (
            <>
              {/* Editor Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFEAE0]">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeNote.collection}
                    onChange={(e) =>
                      void onUpdateNote(activeNote.id, {
                        collection: e.target.value as NoteCollection,
                      })
                    }
                    className="px-2.5 py-1 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-md"
                  >
                    {activeNote.collection === 'Operating Principles' && (
                      <option value="Operating Principles" disabled>
                        Operating Principles (Legacy)
                      </option>
                    )}
                    {ACTIVE_NOTE_COLLECTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={activeNote.linkedCourseId || ''}
                    onChange={(e) => {
                      const nextCourseId = e.target.value;
                      void flushPendingAutosave().then(() =>
                        onUpdateNote(activeNote.id, {
                          linkedCourseId: nextCourseId,
                          ...(nextCourseId !== (activeNote.linkedCourseId || '')
                            ? { linkedModuleId: '' }
                            : {}),
                        })
                      );
                    }}
                    aria-label="Denote note to course"
                    className={`px-2.5 py-1 text-xs border rounded-md max-w-[190px] font-medium transition-colors ${
                      activeLinkedCourse
                        ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                        : 'bg-[#F7F4EC] border-[#E2DBD0] text-[#1E221F]'
                    }`}
                  >
                    <option value="">Denote to Course...</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} · ${c.title}` : c.title}
                      </option>
                    ))}
                  </select>

                  {activeLinkedCourse && activeLinkedCourse.modules.length > 0 && (
                    <select
                      value={activeNote.linkedModuleId || ''}
                      onChange={(e) =>
                        void onUpdateNote(activeNote.id, { linkedModuleId: e.target.value })
                      }
                      aria-label="Link syllabus module"
                      className={`px-2.5 py-1 text-xs border rounded-md max-w-[180px] transition-colors ${
                        activeNote.linkedModuleId
                          ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E] font-medium'
                          : 'bg-[#F7F4EC] border-[#E2DBD0] text-[#1E221F]'
                      }`}
                    >
                      <option value="">Link Module...</option>
                      {activeLinkedCourse.modules.map((mod) => (
                        <option key={mod.id} value={mod.id}>
                          {mod.title}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={activeNote.linkedGoalId || ''}
                    onChange={(e) =>
                      void onUpdateNote(activeNote.id, { linkedGoalId: e.target.value })
                    }
                    aria-label="Link goal"
                    className="px-2.5 py-1 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-md max-w-[160px]"
                  >
                    <option value="">Link Goal...</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>

                  {projects.length > 0 && (
                    <select
                      value={activeNote.linkedProjectId || ''}
                      onChange={(e) =>
                        void onUpdateNote(activeNote.id, { linkedProjectId: e.target.value })
                      }
                      aria-label="Link project"
                      className={`px-2.5 py-1 text-xs border rounded-md max-w-[170px] transition-colors ${
                        activeNote.linkedProjectId
                          ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E] font-medium'
                          : 'bg-[#F7F4EC] border-[#E2DBD0] text-[#1E221F]'
                      }`}
                    >
                      <option value="">Link Project...</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E635C]">
                  <span className="tabular-nums-mono">
                    {saveState === 'saving' ? 'Saving...' : 'Saved'} · {wordCount} words
                  </span>
                  <button
                    type="button"
                    disabled={formattingMath || !draftContent.trim()}
                    onClick={() => void handleFormatNoteEquations()}
                    title="Convert raw or garbled equation symbols in this note to clean LaTeX"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#E5EFE9] hover:bg-[#D5E6DC] text-[#2D4A3E] rounded-md whitespace-nowrap disabled:opacity-50"
                  >
                    {formattingMath ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {formattingMath ? 'Formatting...' : 'Format Math'}
                  </button>

                  {/* 3-Mode Scholar's Folio Mode Switcher + Full-Screen Study Session Trigger */}
                  <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#EFEAE0] rounded-lg">
                    {(
                      [
                        { id: 'write', label: 'Write', icon: Pencil },
                        { id: 'split', label: 'Split Math', icon: Columns2 },
                        { id: 'read', label: 'Read', icon: Eye },
                      ] as { id: FolioMode; label: string; icon: React.ComponentType<{ className?: string }> }[]
                    ).map((m) => {
                      const Icon = m.icon;
                      const active = folioMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setModeForNote(m.id, activeNote.id)}
                          className={`relative inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                            active ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="notes-folio-mode-pill"
                              transition={ARANYA_SPRING}
                              className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-2xs"
                            />
                          )}
                          <Icon className="w-3 h-3 relative z-10" />
                          <span className="relative z-10">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {(activeNote.collection === 'Course Notes' ||
                    Boolean(activeNote.linkedCourseId)) && (
                    <button
                      type="button"
                      onClick={() => setStudySession({ open: true, method: 'blurting' })}
                      title="Open Active Recall study session"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] active:scale-[0.96] rounded-md whitespace-nowrap transition-[background-color,transform]"
                    >
                      <GraduationCap className="w-3 h-3" />
                      Study
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setZenMode((z) => !z)}
                    title={zenMode ? 'Exit Zen Manuscript Sheet' : 'Zen Manuscript Sheet (hide sidebars)'}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md whitespace-nowrap transition-colors ${
                      zenMode
                        ? 'bg-[#2D4A3E] text-[#FFFDF9]'
                        : 'bg-[#EFEAE0] hover:bg-[#E2DBD0] text-[#1E221F]'
                    }`}
                  >
                    {zenMode ? (
                      <>
                        <Minimize2 className="w-3 h-3" /> Exit Zen
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" /> Zen Sheet
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteNote(activeNote.id)}
                    aria-label="Delete note"
                    className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] rounded-md"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Clear Course-to-Sources Live Connection Banner */}
              {activeLinkedCourse && (
                <div className="px-3.5 py-2 bg-[#E5EFE9]/75 border border-[#2D4A3E]/25 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#2D4A3E]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Auto-synced to{' '}
                      <strong>
                        {activeLinkedCourse.code
                          ? `${activeLinkedCourse.code} · ${activeLinkedCourse.title}`
                          : activeLinkedCourse.title}
                      </strong>{' '}
                      Course Sources &amp; Notebook
                    </span>
                  </span>
                  <div className="flex items-center gap-3">
                    {onNavigateToCourseInStudy && (
                      <button
                        type="button"
                        onClick={async () => {
                          await flushPendingAutosave();
                          onNavigateToCourseInStudy(activeLinkedCourse.id);
                        }}
                        className="inline-flex items-center gap-1 font-medium text-[#5E635C] hover:text-[#1E221F] hover:underline whitespace-nowrap"
                      >
                        <BookOpen className="w-3 h-3" />
                        Course Sources
                      </button>
                    )}
                    {onOpenCourseNotebook && (
                      <button
                        type="button"
                        onClick={async () => {
                          await flushPendingAutosave();
                          await onOpenCourseNotebook(activeLinkedCourse);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-[#2D4A3E] hover:underline whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        Open Course Notebook →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Title */}
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => {
                  setDraftTitle(e.target.value);
                  scheduleAutosave(activeNote.id, e.target.value, draftContent);
                }}
                placeholder="Note title..."
                maxLength={200}
                className="w-full font-editorial text-2xl font-medium bg-transparent text-[#1E221F] focus:outline-none"
              />

              {/* Attached Drive Docs strip */}
              {activeNote.driveAttachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 py-2 border-y border-[#EFEAE0] text-xs">
                  <span className="text-[#5E635C] font-medium flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" /> Attached Drive Docs:
                  </span>
                  {activeNote.driveAttachments.map((att) => (
                    <span key={att.id} className="inline-flex items-center gap-1 text-[#2D4A3E]">
                      <a
                        href={att.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:underline inline-flex items-center gap-0.5"
                      >
                        {att.name}
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleRemoveDriveAttachment(att.id)}
                        aria-label="Detach Drive document"
                        className="text-[#5E635C] hover:text-[#B03A3A]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Live Ink-to-Action Harvester & Selection Quill */}
              <NoteActionHarvester
                content={draftContent}
                selectedText={selectedText}
                hasContent={Boolean(draftContent.trim() || draftTitle.trim())}
                onClearSelection={() => {
                  setSelectedText('');
                  window.getSelection()?.removeAllRanges();
                }}
                onPromoteTodoLine={(act) => handlePromoteLinesToTasks([act])}
                onPromoteAllTodos={(acts) => handlePromoteLinesToTasks(acts)}
                onPromoteSelectionToTask={(text) =>
                  onPromoteActionToTask({ title: text, note: activeNote })
                }
                onDistillSelectionToLesson={(insight) =>
                  onDistillToLesson({ insight, note: activeNote })
                }
                onOpenInNotebook={() =>
                  onOpenNoteInNotebook(activeNote, draftTitle, draftContent)
                }
              />

              {/* Stitch-Bound Scholar's Folio Canvas (Optional Pinned Reference Leaf + Active Note Leaf) */}
              <div
                className={`flex-1 grid grid-cols-1 ${
                  referenceNote ? 'lg:grid-cols-2 gap-6' : ''
                } items-stretch`}
              >
                <AnimatePresence initial={false}>
                  {referenceNote && (
                    <FolioReferencePane
                      key={referenceNote.id}
                      notes={notes}
                      referenceNote={referenceNote}
                      activeNoteId={activeNote.id}
                      onChangeReferenceId={setReferenceNoteId}
                      onCloseReference={() => {
                        setReferenceNoteId(null);
                        setSidebarHiddenForSplit(false);
                      }}
                      onQuoteSelection={handleInsertQuoteFromReference}
                    />
                  )}
                </AnimatePresence>

                <motion.div
                  key={activeNote.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, ease: ARANYA_EASE }}
                  className="flex-1 flex flex-col gap-3 min-w-0"
                >
                  {/* Inline `/` Manuscript Command Ribbon */}
                  <AnimatePresence initial={false}>
                    {slashTrigger && (folioMode === 'write' || folioMode === 'split') && (
                      <SlashCommandRibbon
                        query={slashTrigger.query}
                        selectedIndex={slashIndex}
                        onSelectTemplate={applySlashTemplate}
                      />
                    )}
                  </AnimatePresence>

                  <div className="flex-1 flex items-stretch justify-between gap-4 min-w-0">
                    <div
                      ref={previewContainerRef}
                      onMouseUp={() => {
                        if (folioMode === 'write') return;
                        const sel = window.getSelection();
                        if (!sel || sel.isCollapsed || !previewContainerRef.current) return;
                        if (
                          (sel.anchorNode && previewContainerRef.current.contains(sel.anchorNode)) ||
                          (sel.focusNode && previewContainerRef.current.contains(sel.focusNode))
                        ) {
                          setSelectedText(sel.toString().trim());
                        }
                      }}
                      className={`flex-1 min-w-0 ${
                        folioMode === 'split'
                          ? 'grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch'
                          : referenceNote
                            ? 'max-w-full'
                            : 'max-w-[72ch]'
                      }`}
                    >
                      {(folioMode === 'write' || folioMode === 'split') && (
                        <textarea
                          ref={editorTextareaRef}
                          value={draftContent}
                          onSelect={(e) => {
                            const ta = e.currentTarget;
                            if (ta.selectionEnd > ta.selectionStart) {
                              setSelectedText(
                                ta.value.slice(ta.selectionStart, ta.selectionEnd).trim()
                              );
                            } else {
                              setSelectedText('');
                            }
                          }}
                          onKeyDown={(e) => {
                            if (!slashTrigger) return;
                            const matches = SLASH_TEMPLATES.filter(
                              (t) =>
                                !slashTrigger.query ||
                                t.id.includes(slashTrigger.query) ||
                                t.label.toLowerCase().includes(slashTrigger.query)
                            );
                            if (matches.length === 0) return;

                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setSlashIndex((i) => (i + 1) % matches.length);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setSlashIndex((i) => (i - 1 + matches.length) % matches.length);
                            } else if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              applySlashTemplate(matches[slashIndex % matches.length]);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setSlashTrigger(null);
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            const cursor = e.target.selectionStart ?? val.length;
                            setDraftContent(val);
                            const trig = detectSlashCommandTrigger(val, cursor);
                            setSlashTrigger(trig);
                            if (trig) setSlashIndex(0);
                            scheduleAutosave(activeNote.id, draftTitle, val);
                          }}
                          placeholder="Write in clean Markdown... (Type / at the start of any line for Cornell, Meeting, Math, or Task blocks)"
                          className={`w-full h-full min-h-[420px] resize-y bg-transparent text-[15px] leading-relaxed text-[#1E221F] focus:outline-none ${
                            folioMode === 'split'
                              ? 'md:pr-4 md:border-r md:border-[#EFEAE0]'
                              : ''
                          }`}
                        />
                      )}

                      {folioMode === 'split' && (
                        <div className="min-w-0 overflow-y-auto max-h-[560px] bg-[#FAF7F0]/65 border border-[#EFEAE0] rounded-xl p-4">
                          <p className="text-[10px] uppercase tracking-wider font-semibold text-[#2D4A3E] mb-2">
                            Live KaTeX &amp; Prose Mirror
                          </p>
                          <RichMarkdown className="text-sm text-[#1E221F]">
                            {draftContent || '*Live preview appears here as you write…*'}
                          </RichMarkdown>
                        </div>
                      )}

                      {folioMode === 'read' && (
                        <RichMarkdown className="text-sm text-[#1E221F]">
                          {draftContent || '*No content yet.*'}
                        </RichMarkdown>
                      )}
                    </div>

                    <ManuscriptSpine
                      content={draftContent}
                      onJumpToHeading={(heading: ParsedHeading, idx: number) => {
                        if (folioMode === 'read' && previewContainerRef.current) {
                          const headingEls = previewContainerRef.current.querySelectorAll('h1, h2, h3');
                          headingEls[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        } else if (editorTextareaRef.current) {
                          const ta = editorTextareaRef.current;
                          ta.focus();
                          ta.setSelectionRange(heading.charIndex, heading.charIndex);
                          const scrollTarget = Math.max(
                            0,
                            heading.ratio * ta.scrollHeight - ta.clientHeight * 0.25
                          );
                          ta.scrollTo({ top: scrollTarget, behavior: 'smooth' });
                        }
                      }}
                    />
                  </div>
                </motion.div>
              </div>
            </>
          )}
        </section>

        {/* Collapsible Google Drive Reference Drawer */}
        {showDriveDrawer && (
          <aside className="lg:col-span-3 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#1E221F]">Google Drive</h3>
              <button
                type="button"
                onClick={() => setShowDriveDrawer(false)}
                className="p-1 text-[#5E635C] hover:text-[#1E221F]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {!googleConnected ? (
              <p className="text-xs text-[#5E635C] leading-relaxed">
                Reconnect Google Suite in Integrations to search and import your Google Docs and Drive files here.
              </p>
            ) : (
              <>
                <form onSubmit={(e) => void handleSearchDrive(e)} className="flex gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3 h-3 text-[#5E635C] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={driveSearchQuery}
                      onChange={(e) => setDriveSearchQuery(e.target.value)}
                      placeholder="Search Drive (e.g. CSE 2231)..."
                      className="w-full pl-7 pr-2 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchingDrive}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg disabled:opacity-50"
                  >
                    {searchingDrive ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Find'}
                  </button>
                </form>

                {driveSearchResults !== null && (
                  <div className="flex items-center justify-between text-[11px] text-[#5E635C]">
                    <span className="truncate">
                      {activeFolderName ? `Folder: ${activeFolderName} (${visibleDriveFiles.length})` : `${visibleDriveFiles.length} matches`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDriveSearchQuery('');
                        setDriveSearchResults(null);
                        setActiveFolderName(null);
                        setSelectedDriveIds([]);
                      }}
                      className="text-[#2D4A3E] hover:underline shrink-0 ml-2"
                    >
                      Show recent
                    </button>
                  </div>
                )}

                {visibleDriveFiles.length > 0 && (
                  <div className="flex items-center justify-between gap-2 py-1 border-y border-[#EFEAE0] text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDriveIds(
                          selectedDriveIds.length === visibleDriveFiles.length
                            ? []
                            : visibleDriveFiles.map((f) => f.id)
                        )
                      }
                      className="text-[#5E635C] hover:text-[#1E221F]"
                    >
                      {selectedDriveIds.length === visibleDriveFiles.length ? 'Clear all' : 'Select all'}
                    </button>
                    {selectedDriveIds.length > 0 && (
                      <button
                        type="button"
                        disabled={batchImportingDrive}
                        onClick={() => void handleBatchImportDrive()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#A84B2F] text-[#FFFDF9] font-medium hover:bg-[#8E3E26] disabled:opacity-50"
                      >
                        {batchImportingDrive ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        {batchImportingDrive && driveImportProgress
                          ? `${driveImportProgress.done}/${driveImportProgress.total}...`
                          : `Import (${selectedDriveIds.length})`}
                      </button>
                    )}
                  </div>
                )}

                {visibleDriveFiles.length === 0 ? (
                  <p className="text-xs text-[#5E635C] py-2">
                    {driveSearchResults !== null
                      ? 'No Drive files matched that search.'
                      : 'No recent Drive files returned.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFEAE0] max-h-[500px] overflow-y-auto">
                    {visibleDriveFiles.map((file) => {
                      const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                      const alreadyAttached = activeNote?.driveAttachments.some(
                        (a) => a.id === file.id
                      );
                      const checked = selectedDriveIds.includes(file.id);
                      return (
                        <div key={file.id} className="py-2.5 space-y-1">
                          <div className="flex items-start gap-2">
                            {isFolder ? (
                              <FolderOpen className="w-3.5 h-3.5 text-[#A84B2F] shrink-0 mt-0.5" />
                            ) : (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setSelectedDriveIds((prev) =>
                                    e.target.checked
                                      ? [...prev, file.id]
                                      : prev.filter((id) => id !== file.id)
                                  );
                                }}
                                aria-label={`Select ${file.name}`}
                                className="mt-0.5 rounded accent-[#2D4A3E]"
                              />
                            )}
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-medium text-[#1E221F] hover:text-[#2D4A3E] inline-flex items-center gap-1 break-words flex-1 min-w-0"
                            >
                              <span className="truncate">{file.name}</span>
                              <ArrowUpRight className="w-3 h-3 shrink-0" />
                            </a>
                          </div>
                          <div className="flex items-center justify-between gap-2 pl-5 text-[11px] text-[#5E635C]">
                            <span>{isFolder ? 'Folder' : file.modifiedTime ? file.modifiedTime.slice(0, 10) : 'Drive'}</span>
                            {isFolder ? (
                              <button
                                type="button"
                                onClick={() => void handleOpenDriveFolder(file)}
                                className="inline-flex items-center gap-1 text-[#2D4A3E] font-medium hover:underline"
                              >
                                <FolderOpen className="w-3 h-3" />
                                Open Folder
                              </button>
                            ) : (
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  disabled={importingDriveId === file.id}
                                  onClick={() => void handleImportDriveAsNote(file)}
                                  className="inline-flex items-center gap-1 text-[#A84B2F] font-medium hover:underline disabled:opacity-45"
                                >
                                  {importingDriveId === file.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3" />
                                  )}
                                  Import Note
                                </button>
                                {activeNote && (
                                  <button
                                    type="button"
                                    disabled={alreadyAttached}
                                    onClick={() => void handleAttachDriveFile(file)}
                                    className="text-[#2D4A3E] font-medium hover:underline disabled:opacity-45"
                                  >
                                    {alreadyAttached ? 'Attached' : '+ Attach'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </div>

      {/* Full-Screen Active Recall Study Session Arena */}
      <AnimatePresence>
        {studySession.open && activeNote && (
          <ActiveRecallSessionModal
            primaryNote={activeNote}
            liveTitle={draftTitle}
            liveContent={draftContent}
            allNotes={notes}
            linkedCourse={courses.find((c) => c.id === activeNote.linkedCourseId)}
            showDevanagari={showDevanagari}
            initialMethod={studySession.method}
            studyDecks={studyDecks}
            onUpsertStudyDeck={onUpsertStudyDeck}
            onRecordStudyAttempt={onRecordStudyAttempt}
            onLogCourseMinutes={onLogCourseStudyMinutes}
            onSaveRevisionAsNote={async (revTitle, revContent) => {
              const createdId = await onCreateNote({
                title: revTitle.slice(0, 180),
                collection: activeNote.collection,
                content: revContent,
                linkedCourseId: activeNote.linkedCourseId || undefined,
                linkedModuleId: activeNote.linkedModuleId || undefined,
                linkedProjectId: activeNote.linkedProjectId || undefined,
              });
              setModeForNote('read', createdId);
            }}
            onClose={() => setStudySession((prev) => ({ ...prev, open: false }))}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
