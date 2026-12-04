import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RichMarkdown } from '../components/RichMarkdown';
import {
  ArrowUpRight,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  NOTE_COLLECTIONS,
  type CourseItem,
  type DriveAttachment,
  type DriveFileItem,
  type GoalItem,
  type LifeLesson,
  type NoteCollection,
  type NoteItem,
} from '../types/aranya';
import {
  exportDriveDocContent,
  extractNoteFromFile,
  formatNoteEquations,
  listDriveFolderFiles,
  searchDriveFiles,
} from '../lib/api';
import { runWithConcurrency } from '../lib/concurrency';
import type { CreateNoteInput } from '../lib/firestore';

interface NotesViewProps {
  showDevanagari: boolean;
  notes: NoteItem[];
  courses: CourseItem[];
  goals: GoalItem[];
  lifeLessons: LifeLesson[];
  driveFiles: DriveFileItem[];
  googleConnected: boolean;
  onCreateNote: (input: {
    title: string;
    collection: NoteCollection;
    content?: string;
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
        | 'linkedGoalId'
        | 'linkedLessonId'
        | 'driveAttachments'
      >
    >
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
}

export function NotesView({
  showDevanagari,
  notes,
  courses,
  goals,
  lifeLessons,
  driveFiles,
  googleConnected,
  onCreateNote,
  onCreateNotesBatch,
  onUpdateNote,
  onDeleteNote,
}: NotesViewProps) {
  const [collectionFilter, setCollectionFilter] = useState<NoteCollection | 'All'>('All');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(notes[0]?.id || null);
  const [previewMode, setPreviewMode] = useState(false);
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
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Local editor draft state for instant typing + debounced Firestore sync
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const debounceRef = useRef<number | null>(null);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes
      .filter((n) => collectionFilter === 'All' || n.collection === collectionFilter)
      .filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q)
      );
  }, [notes, collectionFilter, search]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || filteredNotes[0] || null,
    [notes, selectedId, filteredNotes]
  );

  // Hydrate draft when switching selected note
  useEffect(() => {
    if (activeNote) {
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setSaveState('saved');
    }
  }, [activeNote?.id]);

  const scheduleAutosave = (noteId: string, nextTitle: string, nextContent: string) => {
    setSaveState('saving');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void onUpdateNote(noteId, {
        title: nextTitle.trim() || 'Untitled Note',
        content: nextContent,
      }).finally(() => setSaveState('saved'));
    }, 650);
  };

  const handleNewNote = async () => {
    const col: NoteCollection =
      collectionFilter === 'All' ? 'Course Notes' : collectionFilter;
    const id = await onCreateNote({
      title: 'Untitled Note',
      collection: col,
      content: '',
    });
    setSelectedId(id);
    setPreviewMode(false);
  };

  const handleFormatNoteEquations = async () => {
    if (!activeNote || !draftContent.trim() || formattingMath) return;
    setFormattingMath(true);
    setUploadError(null);
    setSaveState('saving');
    try {
      const result = await formatNoteEquations(draftContent);
      setDraftContent(result.content);
      await onUpdateNote(activeNote.id, {
        title: draftTitle.trim() || 'Untitled Note',
        content: result.content,
      });
      setPreviewMode(true);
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
      collectionFilter === 'All' ? 'Course Notes' : collectionFilter;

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
        const createdIds = await onCreateNotesBatch(preparedNotes);
        const lastId = createdIds[createdIds.length - 1];
        if (lastId) {
          setSelectedId(lastId);
          setPreviewMode(true);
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
      collectionFilter === 'All' ? 'Course Notes' : collectionFilter;
    try {
      const exported = await exportDriveDocContent(file.id);
      const id = await onCreateNote({
        title: exported.title || file.name,
        collection: col,
        content: exported.content,
      });
      setSelectedId(id);
      setPreviewMode(true);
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
      collectionFilter === 'All' ? 'Course Notes' : collectionFilter;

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
        const createdIds = await onCreateNotesBatch(preparedNotes);
        const lastId = createdIds[createdIds.length - 1];
        if (lastId) {
          setSelectedId(lastId);
          setPreviewMode(true);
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

      {/* Collection Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['All', ...NOTE_COLLECTIONS] as (NoteCollection | 'All')[]).map((col) => (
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

      {/* Two-Pane Writing Workspace (+ optional Google Drive Reference Drawer) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Note Index (also accepts drag-and-drop file uploads) */}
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
          className={`lg:col-span-4 bg-[#FFFDF9] border rounded-xl p-4 space-y-3 transition-colors ${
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
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setSelectedId(n.id)}
                  className={`w-full text-left p-3 rounded-lg transition-colors ${
                    selected ? 'bg-[#E5EFE9]/75' : 'hover:bg-[#F7F4EC]'
                  }`}
                >
                  <p className="text-sm font-medium text-[#1E221F] truncate">{n.title}</p>
                  <p className="text-xs text-[#5E635C] mt-0.5 truncate">
                    {n.collection}
                    {n.driveAttachments.length > 0
                      ? ` · ${n.driveAttachments.length} Drive doc`
                      : ''}
                  </p>
                  {n.content && (
                    <p className="text-xs text-[#5E635C]/85 mt-1 line-clamp-2">{n.content}</p>
                  )}
                </button>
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

        {/* Main Writing Canvas */}
        <section
          className={`${
            showDriveDrawer ? 'lg:col-span-5' : 'lg:col-span-8'
          } bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 md:p-8 space-y-5 min-h-[600px] flex flex-col`}
        >
          {!activeNote ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-16">
              <h2 className="font-editorial text-xl font-medium">Open a calm page</h2>
              <p className="text-sm text-[#5E635C] max-w-sm">
                Write course notes, essays, venture specs, or operating principles in clean Markdown with live cloud autosave.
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
                    {NOTE_COLLECTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={activeNote.linkedCourseId || ''}
                    onChange={(e) =>
                      void onUpdateNote(activeNote.id, { linkedCourseId: e.target.value })
                    }
                    aria-label="Link course"
                    className="px-2.5 py-1 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-md max-w-[160px]"
                  >
                    <option value="">Link Course...</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code || c.title}
                      </option>
                    ))}
                  </select>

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

                  <select
                    value={activeNote.linkedLessonId || ''}
                    onChange={(e) =>
                      void onUpdateNote(activeNote.id, { linkedLessonId: e.target.value })
                    }
                    aria-label="Link life lesson"
                    className="px-2.5 py-1 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-md max-w-[160px]"
                  >
                    <option value="">Link Lesson...</option>
                    {lifeLessons.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 text-xs text-[#5E635C]">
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
                  <button
                    type="button"
                    onClick={() => setPreviewMode((p) => !p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#EFEAE0] hover:bg-[#E2DBD0] text-[#1E221F] rounded-md whitespace-nowrap"
                  >
                    {previewMode ? (
                      <>
                        <Pencil className="w-3 h-3" /> Edit
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3" /> Preview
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

              {/* Markdown Canvas (65–72ch comfortable reading measure) */}
              <div className="flex-1 max-w-[70ch]">
                {previewMode ? (
                  <RichMarkdown className="text-sm text-[#1E221F]">
                    {draftContent || '*No content yet.*'}
                  </RichMarkdown>
                ) : (
                  <textarea
                    value={draftContent}
                    onChange={(e) => {
                      setDraftContent(e.target.value);
                      scheduleAutosave(activeNote.id, draftTitle, e.target.value);
                    }}
                    placeholder="Write in clean Markdown..."
                    className="w-full h-full min-h-[420px] resize-y bg-transparent text-[15px] leading-relaxed text-[#1E221F] focus:outline-none"
                  />
                )}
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
    </div>
  );
}
