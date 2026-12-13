import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  LIFE_PILLARS,
  type CanvasCourseSummary,
  type CourseItem,
  type CourseModule,
  type ExternalTask,
  type LifeLesson,
  type LifePillar,
  type NotebookItem,
  type NoteItem,
} from '../types/aranya';
import { getTodayKey, makeSafeId } from '../lib/firestore';
import { motion } from 'motion/react';
import { LotusDivider } from '../components/SacredMotifs';
import { ARANYA_SPRING } from '../components/MotionPrimitives';
import { BodhiSyllabusPath } from '../components/dynamics/BodhiSyllabusPath';
import {
  computeLessonFreshnessPct,
  VivekaContemplationDeck,
} from '../components/dynamics/VivekaContemplationDeck';

interface StudyWisdomViewProps {
  showDevanagari: boolean;
  courses: CourseItem[];
  lifeLessons: LifeLesson[];
  notes: NoteItem[];
  notebooks?: NotebookItem[];
  focusedCourseId?: string | null;
  onConsumeFocusedCourseId?: () => void;
  canvasCourses: CanvasCourseSummary[];
  canvasTasks: ExternalTask[];
  onCreateCourse: (input: {
    title: string;
    code?: string;
    kind: 'course' | 'skill';
    instructor?: string;
    canvasCourseId?: string;
    pillar: LifePillar;
  }) => Promise<void>;
  onUpdateCourseModules: (courseId: string, modules: CourseModule[]) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  onStartFocusForCourse: (course: CourseItem) => void;
  onOpenCourseNotebook: (course: CourseItem) => Promise<void>;
  onOpenNoteFromCourse?: (noteId: string) => void;
  onDenoteNoteToCourse?: (noteId: string, courseId: string) => Promise<void>;
  onUnlinkNoteFromCourse?: (noteId: string) => Promise<void>;
  onCreateLesson: (input: {
    title: string;
    insight: string;
    context?: string;
    pillar: LifePillar;
    revisitIntervalDays: number;
  }) => Promise<void>;
  onReviewLesson: (lesson: LifeLesson) => Promise<void>;
  onTogglePinLesson: (lesson: LifeLesson) => Promise<void>;
  onDeleteLesson: (lessonId: string) => Promise<void>;
}

export function StudyWisdomView({
  showDevanagari,
  courses,
  lifeLessons,
  notes,
  notebooks = [],
  focusedCourseId,
  onConsumeFocusedCourseId,
  canvasCourses,
  canvasTasks,
  onCreateCourse,
  onUpdateCourseModules,
  onDeleteCourse,
  onStartFocusForCourse,
  onOpenCourseNotebook,
  onOpenNoteFromCourse,
  onDenoteNoteToCourse,
  onUnlinkNoteFromCourse,
  onCreateLesson,
  onReviewLesson,
  onTogglePinLesson,
  onDeleteLesson,
}: StudyWisdomViewProps) {
  const [mode, setMode] = useState<'abhyasa' | 'viveka'>('abhyasa');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(courses[0]?.id || null);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [cTitle, setCTitle] = useState('');
  const [cCode, setCCode] = useState('');
  const [cKind, setCKind] = useState<'course' | 'skill'>('course');
  const [cInstructor, setCInstructor] = useState('');
  const [cPillar, setCPillar] = useState<LifePillar>('Vidya');

  // Viveka state
  const [lessonPillarFilter, setLessonPillarFilter] = useState<LifePillar | 'All'>('All');
  const [lessonSearch, setLessonSearch] = useState('');
  const [showLessonForm, setShowLessonForm] = useState(false);
  const [lTitle, setLTitle] = useState('');
  const [lInsight, setLInsight] = useState('');
  const [lContext, setLContext] = useState('');
  const [lPillar, setLPillar] = useState<LifePillar>('Atman');
  const [lInterval, setLInterval] = useState(30);
  const moduleInputRef = useRef<HTMLInputElement | null>(null);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) || courses[0] || null,
    [courses, selectedCourseId]
  );

  useEffect(() => {
    if (!focusedCourseId) return;
    if (courses.some((c) => c.id === focusedCourseId)) {
      setMode('abhyasa');
      setSelectedCourseId(focusedCourseId);
      onConsumeFocusedCourseId?.();
    }
  }, [focusedCourseId, courses, onConsumeFocusedCourseId]);

  const selectedCourseNotes = useMemo(
    () => (selectedCourse ? notes.filter((n) => n.linkedCourseId === selectedCourse.id) : []),
    [notes, selectedCourse]
  );

  const selectedCourseNotebook = useMemo(
    () =>
      selectedCourse
        ? notebooks.find((nb) => nb.linkedCourseId === selectedCourse.id) || null
        : null,
    [notebooks, selectedCourse]
  );

  const availableNotesToDenote = useMemo(
    () =>
      selectedCourse
        ? notes.filter((n) => n.linkedCourseId !== selectedCourse.id)
        : [],
    [notes, selectedCourse]
  );

  const unimportedCanvasCourses = useMemo(() => {
    const existingCanvasIds = new Set(courses.map((c) => c.canvasCourseId).filter(Boolean));
    return canvasCourses.filter((cc) => !existingCanvasIds.has(cc.id));
  }, [courses, canvasCourses]);

  const filteredLessons = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    return lifeLessons
      .filter((l) => lessonPillarFilter === 'All' || l.pillar === lessonPillarFilter)
      .filter(
        (l) =>
          !q ||
          l.title.toLowerCase().includes(q) ||
          l.insight.toLowerCase().includes(q) ||
          (l.context || '').toLowerCase().includes(q)
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [lifeLessons, lessonPillarFilter, lessonSearch]);

  const todayKey = getTodayKey();

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cTitle.trim()) return;
    await onCreateCourse({
      title: cTitle.trim(),
      code: cCode.trim() || undefined,
      kind: cKind,
      instructor: cInstructor.trim() || undefined,
      pillar: cPillar,
    });
    setCTitle('');
    setCCode('');
    setCInstructor('');
    setShowCourseForm(false);
  };

  const handleAddModule = async (course: CourseItem) => {
    if (!newModuleTitle.trim()) return;
    const next: CourseModule[] = [
      ...course.modules,
      { id: makeSafeId('mod'), title: newModuleTitle.trim().slice(0, 160), completed: false },
    ];
    await onUpdateCourseModules(course.id, next);
    setNewModuleTitle('');
  };

  const handleToggleModule = async (course: CourseItem, modId: string) => {
    const next = course.modules.map((m) =>
      m.id === modId ? { ...m, completed: !m.completed } : m
    );
    await onUpdateCourseModules(course.id, next);
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lTitle.trim() || !lInsight.trim()) return;
    await onCreateLesson({
      title: lTitle.trim(),
      insight: lInsight.trim(),
      context: lContext.trim() || undefined,
      pillar: lPillar,
      revisitIntervalDays: lInterval,
    });
    setLTitle('');
    setLInsight('');
    setLContext('');
    setShowLessonForm(false);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>{mode === 'abhyasa' ? 'Courses & Deliberate Practice' : 'Personal Reflections & Operating Principles'}</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">
                  {mode === 'abhyasa' ? 'अभ्यास' : 'विवेक'}
                </span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">Study & Wisdom</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
            <button
              type="button"
              onClick={() => setMode('abhyasa')}
              className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'abhyasa' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
              }`}
            >
              {mode === 'abhyasa' && (
                <motion.span
                  layoutId="study-mode-pill"
                  transition={ARANYA_SPRING}
                  className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
                />
              )}
              <span className="relative z-10">Courses &amp; Skills</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('viveka')}
              className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'viveka' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
              }`}
            >
              {mode === 'viveka' && (
                <motion.span
                  layoutId="study-mode-pill"
                  transition={ARANYA_SPRING}
                  className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
                />
              )}
              <span className="relative z-10">Life Lessons ({lifeLessons.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              mode === 'abhyasa'
                ? setShowCourseForm((s) => !s)
                : setShowLessonForm((s) => !s)
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {mode === 'abhyasa' ? 'Add Track' : 'Record Lesson'}
          </button>
        </div>
      </div>

      {/* MODE 1: ABHYASA (Courses & Self-Directed Skills) */}
      {mode === 'abhyasa' && (
        <div className="space-y-6">
          {/* Canvas Sync Banner if Canvas courses are available to import */}
          {unimportedCanvasCourses.length > 0 && (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[#2D4A3E]">
                  Live Canvas LMS Courses Available ({unimportedCanvasCourses.length})
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {unimportedCanvasCourses.map((cc) => (
                  <button
                    key={cc.id}
                    type="button"
                    onClick={() =>
                      void onCreateCourse({
                        title: cc.name,
                        code: cc.courseCode,
                        kind: 'course',
                        canvasCourseId: cc.id,
                        pillar: 'Vidya',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2D4A3E]" />
                    Import {cc.courseCode} · {cc.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showCourseForm && (
            <form
              onSubmit={handleAddCourse}
              className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Course or Skill Name
                  </label>
                  <input
                    type="text"
                    required
                    value={cTitle}
                    onChange={(e) => setCTitle(e.target.value)}
                    placeholder="e.g., Operating Systems Design / Conversational Marathi"
                    className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Type</label>
                  <select
                    value={cKind}
                    onChange={(e) => setCKind(e.target.value as 'course' | 'skill')}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  >
                    <option value="course">Academic Course</option>
                    <option value="skill">Self-Directed Skill</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Code / Tag (optional)
                  </label>
                  <input
                    type="text"
                    value={cCode}
                    onChange={(e) => setCCode(e.target.value)}
                    placeholder="e.g., CSE 310"
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Instructor / Source
                  </label>
                  <input
                    type="text"
                    value={cInstructor}
                    onChange={(e) => setCInstructor(e.target.value)}
                    placeholder="e.g., Prof. Sharma / Textbook"
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Pillar</label>
                  <select
                    value={cPillar}
                    onChange={(e) => setCPillar(e.target.value as LifePillar)}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  >
                    {LIFE_PILLARS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCourseForm(false)}
                  className="px-4 py-2 text-xs text-[#5E635C]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
                >
                  Save Track
                </button>
              </div>
            </form>
          )}

          {courses.length === 0 ? (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-10 text-center space-y-3">
              <BookOpen className="w-6 h-6 text-[#5E635C] mx-auto" />
              <h2 className="font-editorial text-xl font-medium">No courses or skill tracks yet</h2>
              <p className="text-sm text-[#5E635C] max-w-md mx-auto">
                Add your university courses or self-directed study tracks (systems architecture, language, literature) to organize syllabus modules, study hours, and Gemini study notebooks.
              </p>
              <button
                type="button"
                onClick={() => setShowCourseForm(true)}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
              >
                Create First Study Track
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left list of courses/skills */}
              <div className="lg:col-span-4 space-y-2">
                {courses.map((c) => {
                  const doneMods = c.modules.filter((m) => m.completed).length;
                  const courseSourceCount = notes.filter((n) => n.linkedCourseId === c.id).length;
                  const active = selectedCourse?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCourseId(c.id)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        active
                          ? 'bg-[#E5EFE9]/70 border-[#2D4A3E]'
                          : 'bg-[#FFFDF9] border-[#E2DBD0] hover:bg-[#EFEAE0]/50'
                      }`}
                    >
                      <p className="text-xs text-[#5E635C] tabular-nums-mono">
                        {c.code ? `${c.code} · ` : ''}
                        {c.kind === 'course' ? 'Course' : 'Skill Track'} · {c.pillar}
                      </p>
                      <p className="font-medium text-sm text-[#1E221F] mt-0.5">{c.title}</p>
                      <p className="text-xs text-[#5E635C] tabular-nums-mono mt-2">
                        {doneMods} / {c.modules.length} modules · {courseSourceCount} note source
                        {courseSourceCount === 1 ? '' : 's'} ·{' '}
                        {Math.round((c.studyMinutesLogged / 60) * 10) / 10}h logged
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Right course workspace */}
              {selectedCourse && (
                <div className="lg:col-span-8 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#EFEAE0] pb-5">
                    <div className="space-y-1">
                      <p className="text-xs text-[#5E635C] tabular-nums-mono">
                        {selectedCourse.code ? `${selectedCourse.code} · ` : ''}
                        {selectedCourse.instructor || selectedCourse.kind} ·{' '}
                        {Math.round((selectedCourse.studyMinutesLogged / 60) * 10) / 10}h Ekagrata logged
                      </p>
                      <h2 className="font-editorial text-2xl font-medium text-[#1E221F]">
                        {selectedCourse.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onOpenCourseNotebook(selectedCourse)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Gemini Notebook
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartFocusForCourse(selectedCourse)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Study Block
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteCourse(selectedCourse.id)}
                        aria-label="Delete course"
                        className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Interactive Winding Bodhi Syllabus Branch */}
                  <BodhiSyllabusPath
                    course={selectedCourse}
                    onToggleModule={(modId) => void handleToggleModule(selectedCourse, modId)}
                    onStartStudyBlock={() => onStartFocusForCourse(selectedCourse)}
                    onFocusAddInput={() => moduleInputRef.current?.focus()}
                  />

                  {/* Modules & Syllabus Checklist */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-[#5E635C] uppercase tracking-wider">
                      Syllabus Modules & Milestones
                    </h3>
                    <div className="divide-y divide-[#EFEAE0]">
                      {selectedCourse.modules.map((mod) => (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => void handleToggleModule(selectedCourse, mod.id)}
                          className="w-full text-left py-2.5 flex items-center gap-3 text-sm group"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              mod.completed
                                ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                                : 'border-[#C5BDB0] group-hover:border-[#2D4A3E]'
                            }`}
                          >
                            {mod.completed && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={
                              mod.completed ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'
                            }
                          >
                            {mod.title}
                          </span>
                        </button>
                      ))}
                      {selectedCourse.modules.length === 0 && (
                        <p className="text-sm text-[#5E635C] py-2">
                          Break this track into weekly modules or chapters below.
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        ref={moduleInputRef}
                        type="text"
                        value={newModuleTitle}
                        onChange={(e) => setNewModuleTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddModule(selectedCourse);
                          }
                        }}
                        placeholder="Add module, chapter, or milestone..."
                        className="flex-1 px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddModule(selectedCourse)}
                        className="px-4 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-lg whitespace-nowrap"
                      >
                        Add Module
                      </button>
                    </div>
                  </div>

                  {/* Course Sources (Auto-Synced with Denoted Notes & Course Notebook) + Canvas Deadlines */}
                  <div className="space-y-6 pt-5 border-t border-[#EFEAE0]">
                    <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-xs font-semibold text-[#1E221F] uppercase tracking-wider">
                              Course Sources ({selectedCourseNotes.length + 1})
                            </h3>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] text-[11px] font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              Auto-synced with Course Notebook
                            </span>
                          </div>
                          <p className="text-xs text-[#5E635C]">
                            Every note denoted to{' '}
                            <strong className="text-[#1E221F]">
                              {selectedCourse.code || selectedCourse.title}
                            </strong>{' '}
                            immediately pops into this course&apos;s sources and grounded Gemini Notebook.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {onDenoteNoteToCourse && availableNotesToDenote.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                const noteId = e.target.value;
                                if (noteId) {
                                  void onDenoteNoteToCourse(noteId, selectedCourse.id);
                                }
                              }}
                              aria-label="Connect existing note to course"
                              className="px-2.5 py-1.5 text-xs font-medium bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg max-w-[210px]"
                            >
                              <option value="">+ Connect Existing Note...</option>
                              {availableNotesToDenote.map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.title}
                                </option>
                              ))}
                            </select>
                          )}

                          <button
                            type="button"
                            onClick={() => void onOpenCourseNotebook(selectedCourse)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Open Course Notebook →
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {/* Live Syllabus Grounding Source */}
                        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#1E221F] truncate">
                              {selectedCourse.code ? `${selectedCourse.code} · ` : ''}
                              {selectedCourse.title} Syllabus
                            </p>
                            <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                              Syllabus tracker · {selectedCourse.modules.length} modules
                            </p>
                          </div>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E5EFE9] text-[#2D4A3E] shrink-0">
                            Synced
                          </span>
                        </div>

                        {/* Denoted Course Notes */}
                        {selectedCourseNotes.map((n) => {
                          const words = n.content.trim() ? n.content.trim().split(/\s+/).length : 0;
                          const inNb = selectedCourseNotebook?.sources.some((s) => s.refId === n.id);
                          return (
                            <div
                              key={n.id}
                              className="group bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenNoteFromCourse?.(n.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <p className="text-xs font-medium text-[#1E221F] group-hover:text-[#2D4A3E] truncate inline-flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-[#A84B2F] shrink-0" />
                                  <span className="truncate">{n.title}</span>
                                  {onOpenNoteFromCourse && (
                                    <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 shrink-0" />
                                  )}
                                </p>
                                <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                                  {words.toLocaleString()} words ·{' '}
                                  {inNb ? 'In Course Notebook' : 'Syncing to Notebook…'}
                                </p>
                              </button>

                              {onUnlinkNoteFromCourse && (
                                <button
                                  type="button"
                                  onClick={() => void onUnlinkNoteFromCourse(n.id)}
                                  title="Unlink note from this course"
                                  aria-label={`Unlink ${n.title} from course`}
                                  className="p-1 text-[#5E635C] hover:text-[#B03A3A] rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}

                        {/* Extra Custom / Drive Sources inside the Course Notebook */}
                        {(selectedCourseNotebook?.sources || [])
                          .filter((s) => s.kind !== 'course' && s.kind !== 'note')
                          .map((src) => (
                            <div
                              key={src.id}
                              className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[#1E221F] truncate">
                                  {src.title}
                                </p>
                                <p className="text-[11px] text-[#5E635C]">
                                  Notebook reading ({src.kind})
                                </p>
                              </div>
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#EFEAE0] text-[#5E635C] shrink-0">
                                {src.enabled ? 'Enabled' : 'Muted'}
                              </span>
                            </div>
                          ))}
                      </div>

                      {selectedCourseNotes.length === 0 && (
                        <p className="text-xs text-[#5E635C]">
                          No notes denoted yet — choose <strong>Denote to Course</strong> on any note in Notes (or use <strong>+ Connect Existing Note</strong> above) and it will automatically populate here and in your Course Notebook.
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-[#5E635C] uppercase tracking-wider">
                        Canvas Deadlines
                      </h3>
                      {canvasTasks
                        .filter(
                          (t) =>
                            selectedCourse.canvasCourseId &&
                            t.listId === selectedCourse.canvasCourseId
                        )
                        .map((t) => (
                          <div key={t.id} className="text-sm text-[#1E221F] py-1">
                            <span>{t.title}</span>
                            {t.dueDate && (
                              <span className="text-xs text-[#5E635C] tabular-nums-mono ml-2">
                                · {t.dueDate}
                              </span>
                            )}
                          </div>
                        ))}
                      {canvasTasks.filter(
                        (t) =>
                          selectedCourse.canvasCourseId &&
                          t.listId === selectedCourse.canvasCourseId
                      ).length === 0 && (
                        <p className="text-xs text-[#5E635C]">
                          No synced Canvas deadlines linked to this track.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODE 2: VIVEKA (Life Lessons & Reflections) */}
      {mode === 'viveka' && (
        <div className="space-y-6">
          {showLessonForm && (
            <form
              onSubmit={handleAddLesson}
              className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Principle / Lesson Title
                  </label>
                  <input
                    type="text"
                    required
                    value={lTitle}
                    onChange={(e) => setLTitle(e.target.value)}
                    placeholder="e.g., Clarity comes from subtraction, not adding more systems"
                    className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Pillar</label>
                    <select
                      value={lPillar}
                      onChange={(e) => setLPillar(e.target.value as LifePillar)}
                      className="w-full px-2.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                    >
                      {LIFE_PILLARS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Revisit</label>
                    <select
                      value={lInterval}
                      onChange={(e) => setLInterval(Number(e.target.value))}
                      className="w-full px-2.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                    >
                      <option value={14}>14d</option>
                      <option value={30}>30d</option>
                      <option value={90}>90d</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Insight / Reflection
                </label>
                <textarea
                  rows={3}
                  required
                  value={lInsight}
                  onChange={(e) => setLInsight(e.target.value)}
                  placeholder="Write the insight clearly so your future self can act on it..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Context / Book / Experience (optional)
                </label>
                <input
                  type="text"
                  value={lContext}
                  onChange={(e) => setLContext(e.target.value)}
                  placeholder="Where did this lesson come from?"
                  className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLessonForm(false)}
                  className="px-4 py-2 text-xs text-[#5E635C]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
                >
                  Save to Viveka
                </button>
              </div>
            </form>
          )}

          {/* 3D Stacked Spaced-Contemplation Deck */}
          {filteredLessons.length > 0 && (
            <VivekaContemplationDeck
              lessons={filteredLessons}
              todayKey={todayKey}
              showDevanagari={showDevanagari}
              onReviewLesson={onReviewLesson}
            />
          )}

          {/* Filter + Search bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', ...LIFE_PILLARS.map((p) => p.id)] as (LifePillar | 'All')[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setLessonPillarFilter(p)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    lessonPillarFilter === p
                      ? 'bg-[#2D4A3E] text-[#FFFDF9]'
                      : 'bg-[#EFEAE0] text-[#5E635C] hover:text-[#1E221F]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#5E635C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={lessonSearch}
                onChange={(e) => setLessonSearch(e.target.value)}
                placeholder="Search reflections..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
            </div>
          </div>

          {filteredLessons.length === 0 ? (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-10 text-center space-y-4">
              <LotusDivider className="max-w-[180px] mx-auto" />
              <h2 className="font-editorial text-xl font-medium">Your wisdom journal awaits</h2>
              <p className="text-sm text-[#5E635C] max-w-md mx-auto">
                Capture personal lessons, book passages, and operating principles. Aranya will resurface them on your Morning Orientation banner at your chosen cadence.
              </p>
              <button
                type="button"
                onClick={() => setShowLessonForm(true)}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
              >
                Capture First Life Lesson
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredLessons.map((lesson) => {
                const dueForReview = lesson.nextRevisitAt <= todayKey;
                const freshnessPct = computeLessonFreshnessPct(lesson, todayKey);
                return (
                  <article
                    key={lesson.id}
                    className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5E635C]">
                        <span>
                          {lesson.pillar}
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums-mono">
                            Revisit every {lesson.revisitIntervalDays}d
                          </span>
                          {dueForReview && (
                            <span className="text-[#A84B2F] font-medium"> · Due for reflection</span>
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void onTogglePinLesson(lesson)}
                            title={lesson.pinned ? 'Unpin from Morning Banner' : 'Pin to Morning Banner'}
                            className={`p-1 rounded-md ${
                              lesson.pinned
                                ? 'text-[#A84B2F] bg-[#F6E9E4]'
                                : 'text-[#5E635C] hover:text-[#1E221F]'
                            }`}
                          >
                            {lesson.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteLesson(lesson.id)}
                            aria-label="Delete life lesson"
                            className="p-1 text-[#5E635C] hover:text-[#B03A3A] rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                        {lesson.title}
                      </h3>

                      <p className="text-sm text-[#1E221F]/90 leading-relaxed whitespace-pre-wrap">
                        {lesson.insight}
                      </p>

                      {lesson.context && (
                        <p className="text-xs text-[#5E635C] italic">{lesson.context}</p>
                      )}
                    </div>

                    <div className="space-y-2 pt-3 border-t border-[#EFEAE0] text-xs">
                      <div className="h-1 bg-[#EFEAE0] rounded-full overflow-hidden" title="Spaced resurfacing cadence progress">
                        <div
                          style={{ width: `${freshnessPct}%` }}
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            dueForReview ? 'bg-[#A84B2F]' : 'bg-[#2D4A3E]/70'
                          }`}
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="tabular-nums-mono text-[#5E635C]">
                          Next revisit: {lesson.nextRevisitAt}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onReviewLesson(lesson)}
                          className="inline-flex items-center gap-1 font-medium text-[#2D4A3E] hover:text-[#223A30] whitespace-nowrap"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Mark Reflected
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
