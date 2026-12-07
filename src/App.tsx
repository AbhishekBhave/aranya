import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  BookOpen,
  Compass,
  FileText,
  Focus,
  Link2,
  Menu,
  Plus,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  clearGoogleAccessToken,
  observeAuth,
  signInWithGoogleWorkspace,
  signOutAranya,
  subscribeGoogleToken,
} from './lib/firebase';
import {
  acknowledgeResetBreak,
  addTaskFocusMinutes,
  createAiChat,
  createCourse,
  createFocusBlock,
  createGoal,
  createLifeLesson,
  createNote,
  createNotesBatch,
  createNotebook,
  createTask,
  deleteAiChat,
  deleteCourse,
  deleteGoal,
  deleteLifeLesson,
  deleteNote,
  deleteNotebook,
  deleteTask,
  ensureUserProfile,
  getTodayKey,
  makeSafeId,
  reviewLifeLesson,
  runDailyTaskRollover,
  saveImportedEvents,
  saveSandhyaReflection,
  subscribeAiChats,
  subscribeCourses,
  subscribeDailyLogs,
  subscribeFocusBlocks,
  subscribeGoals,
  subscribeImportedEvents,
  subscribeLifeLessons,
  subscribeNotebooks,
  subscribeNotes,
  subscribeProfile,
  subscribeTasks,
  toggleDailyHabit,
  togglePinLifeLesson,
  toggleTaskStatus,
  updateAiChatContextFlag,
  updateAiChatMessages,
  updateCourseModules,
  updateCourseStudyMinutes,
  updateFocusBlockStatus,
  updateGoalEffortBlocks,
  updateGoalMilestones,
  updateNote,
  updateNotebookArtifacts,
  updateNotebookMessages,
  updateNotebookSources,
  updateProfilePreferences,
  updateReleasedTriageIds,
  updateSankalpaIds,
  updateSchoolSyncEmail,
  updateTaskDetails,
  updateTaskSchedule,
} from './lib/firestore';
import { getMsUntilNextLocalMidnight } from './lib/taskRollover';
import {
  createGoogleCalendarEvent,
  pushEventToOutlookCalendarWebhook,
  pushTaskToMicrosoftTodoWebhook,
  runMicrosoftEmailSync,
  sendEventEmailToSchool,
  sendTodoEmailToSchool,
  updateGoogleTaskStatus,
  updateMicrosoftTodoStatus,
  useIntegrationsFeed,
} from './lib/api';
import type {
  AiChatThread,
  CourseItem,
  DailyLog,
  ExternalTask,
  ExternalTriageItem,
  FocusBlock,
  GoalItem,
  ImportedEvent,
  LifeLesson,
  LifePillar,
  NavSection,
  NoteItem,
  NotebookItem,
  PendingConfirmation,
  TaskItem,
  ToastNotice,
  UserProfile,
} from './types/aranya';
import { BinduMark, GoogleLogoSvg, LotusDivider } from './components/SacredMotifs';
import { ARANYA_SPRING, PageTransition } from './components/MotionPrimitives';
import { CanopyEntranceOverlay } from './components/dynamics/CanopyThreshold';
import { EkagrataFocusMode } from './components/EkagrataFocusMode';
import { SandhyaModal } from './components/SandhyaModal';
import { QuickAddModal } from './components/QuickAddModal';
import { TodayView } from './views/TodayView';
import { PlanningView } from './views/PlanningView';
import { StudyWisdomView } from './views/StudyWisdomView';
import { NotesView } from './views/NotesView';
import { NotebookChatView } from './views/NotebookChatView';
import { IntegrationsView } from './views/IntegrationsView';

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  devanagari: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'today', label: 'Today', devanagari: 'संकल्प', icon: Sun },
  { id: 'planning', label: 'Planning', devanagari: 'दृष्टि', icon: Compass },
  { id: 'study', label: 'Study & Wisdom', devanagari: 'अभ्यास', icon: BookOpen },
  { id: 'notes', label: 'Notes', devanagari: 'लेखन', icon: FileText },
  { id: 'notebook', label: 'Notebook & Chat', devanagari: 'ज्ञान', icon: Sparkles },
  { id: 'integrations', label: 'Integrations', devanagari: 'संयोग', icon: Link2 },
];

export default function App() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Navigation & Overlays
  const [activeNav, setActiveNav] = useState<NavSection>('today');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [showSandhya, setShowSandhya] = useState(false);
  const [focusOverlay, setFocusOverlay] = useState<{ open: boolean; block: FocusBlock | null }>({
    open: false,
    block: null,
  });
  const [selectedNotebookId, setSelectedNotebookId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [emailSyncRunning, setEmailSyncRunning] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Firestore Real-Time State
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [todayKey, setTodayKey] = useState<string>(() => getTodayKey());
  const rolloverInFlightRef = useRef(false);
  const [focusBlocks, setFocusBlocks] = useState<FocusBlock[]>([]);
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [lifeLessons, setLifeLessons] = useState<LifeLesson[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [notebooks, setNotebooks] = useState<NotebookItem[]>([]);
  const [aiChats, setAiChats] = useState<AiChatThread[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyLog[]>([]);
  const [importedEvents, setImportedEvents] = useState<ImportedEvent[]>([]);

  const showToast = useCallback(
    (message: string, tone: ToastNotice['tone'] = 'default', undoAction?: () => Promise<void> | void) => {
      const id = makeSafeId('toast');
      setToast({ id, message, tone, undoAction });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 5000);
    },
    []
  );

  // Auth & In-Memory Google Token Subscriptions
  useEffect(() => {
    const unsubToken = subscribeGoogleToken((tok) => setGoogleToken(tok));
    const unsubAuth = observeAuth(async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        try {
          await ensureUserProfile(u.uid, u.displayName);
          setProfileReady(true);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Could not initialize workspace');
        }
      } else {
        setProfileReady(false);
        setProfile(null);
        setTasks([]);
        setTasksLoaded(false);
        setFocusBlocks([]);
        setGoals([]);
        setCourses([]);
        setLifeLessons([]);
        setNotes([]);
        setNotebooks([]);
        setAiChats([]);
        setDailyLogs([]);
        setImportedEvents([]);
      }
    });
    return () => {
      unsubToken();
      unsubAuth();
    };
  }, []);

  // Firestore Subscriptions (strictly attached only after auth & root profile are ready)
  useEffect(() => {
    if (!user || !profileReady) return;
    const uid = user.uid;
    const unsubs = [
      subscribeProfile(uid, setProfile),
      subscribeTasks(uid, (items) => {
        setTasks(items);
        setTasksLoaded(true);
      }),
      subscribeFocusBlocks(uid, setFocusBlocks),
      subscribeGoals(uid, setGoals),
      subscribeCourses(uid, setCourses),
      subscribeLifeLessons(uid, setLifeLessons),
      subscribeNotes(uid, setNotes),
      subscribeNotebooks(uid, setNotebooks),
      subscribeAiChats(uid, setAiChats),
      subscribeDailyLogs(uid, setDailyLogs),
      subscribeImportedEvents(uid, setImportedEvents),
    ];
    return () => {
      for (const u of unsubs) u();
    };
  }, [user, profileReady]);

  // Listen for Microsoft 365 popup OAuth completion message
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) return;
      if (event.data?.type === 'MICROSOFT_OAUTH_SUCCESS') {
        void queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
        showToast('Microsoft 365 connected (Outlook & To-Do synced).', 'success');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [queryClient, showToast]);

  // Unified BFF Feed via TanStack Query
  const integrationsQuery = useIntegrationsFeed(Boolean(user && profileReady), googleToken);
  const feed = integrationsQuery.data;

  // Clear stale in-memory Google token if the server reports it is expired
  useEffect(() => {
    const err = feed?.health.google.error?.toLowerCase();
    if (googleToken && feed?.health.google.connected === false && err?.includes('expired')) {
      clearGoogleAccessToken();
    }
  }, [googleToken, feed?.health.google.connected, feed?.health.google.error]);

  // Resolved school Outlook email (Firestore profile takes precedence, falls back to SCHOOL_SYNC_EMAIL secret)
  const activeSchoolEmail = (
    profile?.schoolSyncEmail ||
    feed?.setupInfo.microsoftEmailBridge?.envSchoolEmail ||
    ''
  ).trim();
  const googleConnected = Boolean(feed?.health.google.connected);
  const canSendSchoolTodo = Boolean(
    (googleConnected && activeSchoolEmail) ||
      feed?.setupInfo.microsoftWebhook?.outboundTodoConfigured
  );
  const canSendSchoolEvent = Boolean(
    (googleConnected && activeSchoolEmail) ||
      feed?.setupInfo.microsoftWebhook?.outboundCalendarConfigured
  );

  // Background Gmail [OUTLOOK-SYNC] Email Sync Worker (polls every 60s while tab is visible)
  useEffect(() => {
    if (!user || !profileReady || !googleToken) return;
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await runMicrosoftEmailSync({ forceRescan: false });
        if (res.error?.toLowerCase().includes('expired')) {
          clearGoogleAccessToken();
          return;
        }
        if (res.upsertedCount > 0 || res.deletedCount > 0) {
          await queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
          const total = res.upsertedCount + res.deletedCount;
          showToast(
            `Synced ${total} Outlook update${total === 1 ? '' : 's'} from Gmail.`,
            'success'
          );
        }
      } catch {
        // Silent background retry on next interval
      }
    };
    const intervalId = window.setInterval(() => {
      void poll();
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [user, profileReady, googleToken, queryClient, showToast]);

  const handleRunEmailSyncNow = async (forceRescan = false) => {
    if (!googleToken) {
      showToast('Reconnect Google Suite first to scan Gmail for [OUTLOOK-SYNC] messages.', 'error');
      return;
    }
    setEmailSyncRunning(true);
    try {
      const res = await runMicrosoftEmailSync({ forceRescan });
      await queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
      if (res.error) {
        if (res.error.toLowerCase().includes('expired')) {
          clearGoogleAccessToken();
        }
        showToast(res.error, 'error');
      } else if (res.upsertedCount > 0 || res.deletedCount > 0) {
        showToast(
          `Synced ${res.upsertedCount} updated and ${res.deletedCount} removed Outlook items from Gmail.`,
          'success'
        );
      } else {
        showToast('Gmail scanned — Outlook schedule & To-Do are up to date.', 'default');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Email sync failed.', 'error');
    } finally {
      setEmailSyncRunning(false);
    }
  };

  // Reactive local midnight (12:00 AM) clock so Weekly Board & rollover sync automatically
  useEffect(() => {
    let midnightTimer: number | null = null;

    const syncDateKey = () => {
      const nextKey = getTodayKey();
      setTodayKey((prev) => (prev === nextKey ? prev : nextKey));
    };

    const scheduleNextMidnight = () => {
      if (midnightTimer !== null) {
        window.clearTimeout(midnightTimer);
      }
      midnightTimer = window.setTimeout(() => {
        syncDateKey();
        scheduleNextMidnight();
      }, getMsUntilNextLocalMidnight());
    };

    scheduleNextMidnight();

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        syncDateKey();
        scheduleNextMidnight();
      }
    };
    const fallbackInterval = window.setInterval(syncDateKey, 60_000);
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      if (midnightTimer !== null) window.clearTimeout(midnightTimer);
      window.clearInterval(fallbackInterval);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, []);

  // Firestore Daily Rollover: clear completed past-due tasks & roll overdue tasks forward to today
  useEffect(() => {
    if (!user || !profileReady || !tasksLoaded) return;
    if (rolloverInFlightRef.current) return;

    let cancelled = false;
    rolloverInFlightRef.current = true;

    void runDailyTaskRollover(user.uid, tasks, todayKey, profile?.sankalpaIds)
      .then((res) => {
        if (cancelled) return;
        if (res.deletedCount > 0 || res.rolledOverCount > 0) {
          const parts: string[] = [];
          if (res.deletedCount > 0) {
            parts.push(
              `cleared ${res.deletedCount} completed task${res.deletedCount === 1 ? '' : 's'}`
            );
          }
          if (res.rolledOverCount > 0) {
            parts.push(
              `moved ${res.rolledOverCount} overdue task${res.rolledOverCount === 1 ? '' : 's'} to today`
            );
          }
          showToast(`Daily sync: ${parts.join(' · ')}.`, 'default');
        }
      })
      .catch((err) => {
        console.error('Daily task rollover failed:', err);
      })
      .finally(() => {
        rolloverInFlightRef.current = false;
      });

    return () => {
      cancelled = true;
    };
  }, [user, profileReady, tasksLoaded, tasks, todayKey, profile?.sankalpaIds, showToast]);

  const todayLog = useMemo(
    () => dailyLogs.find((d) => d.dateKey === todayKey),
    [dailyLogs, todayKey]
  );

  const showDevanagari = profile?.showDevanagari ?? true;

  const handleGoogleSignIn = async (forceConsent = false) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const { accessToken } = await signInWithGoogleWorkspace({ forceConsent });

      if (!accessToken) {
        const msg =
          'Google sign-in succeeded but Workspace permissions were not granted. ' +
          'Please click Connect Google Suite and allow Calendar, Tasks, Drive, and Gmail access when prompted.';
        setAuthError(msg);
        showToast(msg, 'error');
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
      showToast('Signed in & Google Suite connected.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setSigningIn(false);
    }
  };

  // --- Core Domain Handlers ---
  const handleTogglePersonalTask = async (task: TaskItem) => {
    if (!user) return;
    const prev = task.status;
    const next = prev === 'done' ? 'todo' : 'done';
    await toggleTaskStatus(user.uid, task.id, next);
    showToast(
      next === 'done' ? `Completed "${task.title}"` : `Reopened "${task.title}"`,
      'default',
      async () => {
        await toggleTaskStatus(user.uid, task.id, prev);
      }
    );
  };

  const handleToggleSankalpa = async (taskId: string) => {
    if (!user || !profile) return;
    const current = profile.sankalpaIds || [];
    if (current.includes(taskId)) {
      await updateSankalpaIds(
        user.uid,
        current.filter((id) => id !== taskId)
      );
      showToast('Released Sankalpa slot.');
    } else {
      if (current.length >= 3) {
        showToast('Aranya holds at most 3 Sankalpas per day. Release one slot first.', 'error');
        return;
      }
      await updateSankalpaIds(user.uid, [...current, taskId]);
      showToast('Pinned to Today’s Sankalpas.', 'success');
    }
  };

  const handlePromoteExternalTask = async (ext: ExternalTask, pinAsSankalpa = false) => {
    if (!user) return;
    const existing = tasks.find(
      (t) =>
        t.externalRef?.source === ext.source && t.externalRef?.externalId === ext.id
    );
    const taskId =
      existing?.id ||
      (await createTask(user.uid, {
        title: ext.title,
        notes: ext.notes,
        horizon: 'today',
        pillar: ext.source === 'canvas' ? 'Vidya' : 'Karma',
        dueDate: ext.dueDate,
        externalRef: {
          source: ext.source,
          externalId: ext.id,
          url: ext.url,
          courseLabel: ext.courseLabel || ext.listTitle,
          listId: ext.listId,
        },
      }));

    if (pinAsSankalpa) {
      await handleToggleSankalpa(taskId);
    } else {
      showToast(`Linked "${ext.title}" into Today.`, 'success');
    }
  };

  // Explicit Confirmation Modal required for all mutating external Workspace / M365 API calls
  const handleToggleExternalTask = (ext: ExternalTask) => {
    const nextStatus: 'todo' | 'done' = ext.status === 'done' ? 'todo' : 'done';
    const providerName = ext.source === 'google-tasks' ? 'Google Tasks' : 'Microsoft To-Do';
    setPendingConfirm({
      title: `Update ${providerName}?`,
      description: `Mark "${ext.title}" as ${nextStatus === 'done' ? 'completed' : 'incomplete'} directly inside your ${providerName} account?`,
      confirmLabel: nextStatus === 'done' ? 'Mark Completed' : 'Reopen Task',
      onConfirm: async () => {
        if (ext.source === 'google-tasks') {
          await updateGoogleTaskStatus(ext.listId, ext.id, nextStatus);
        } else if (ext.source === 'microsoft-todo') {
          await updateMicrosoftTodoStatus(ext.listId, ext.id, nextStatus);
        }
        await queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
        showToast(`Updated in ${providerName}.`, 'success');
      },
    });
  };

  const handlePushBlockToGoogleCal = (block: FocusBlock) => {
    const [hh, mm] = block.startTime.split(':').map(Number);
    const start = new Date(`${block.dateKey}T00:00:00`);
    start.setHours(hh || 9, mm || 0, 0, 0);
    const end = new Date(start.getTime() + block.durationMins * 60 * 1000);

    setPendingConfirm({
      title: 'Add Focus Block to Google Calendar?',
      description: `Create event "${block.title}" (${block.startTime}, ${block.durationMins} min) on your primary Google Calendar?`,
      confirmLabel: 'Create Calendar Event',
      onConfirm: async () => {
        await createGoogleCalendarEvent({
          title: `Ekagrata: ${block.title}`,
          startIso: start.toISOString(),
          endIso: end.toISOString(),
          description: 'Scheduled from Aranya Deep Work Workspace.',
        });
        await queryClient.invalidateQueries({ queryKey: ['integrations-feed'] });
        showToast('Focus block added to Google Calendar.', 'success');
      },
    });
  };

  const handlePushBlockToOutlookCal = (block: FocusBlock) => {
    const [hh, mm] = block.startTime.split(':').map(Number);
    const start = new Date(`${block.dateKey}T00:00:00`);
    start.setHours(hh || 9, mm || 0, 0, 0);
    const end = new Date(start.getTime() + block.durationMins * 60 * 1000);
    const useEmailBridge = Boolean(googleConnected && activeSchoolEmail);

    setPendingConfirm({
      title: useEmailBridge
        ? 'Send [CREATE-EVENT] Sync Email to School Outlook?'
        : 'Push Focus Block to School Outlook Calendar?',
      description: useEmailBridge
        ? `Send a Gmail message tagged [CREATE-EVENT] to ${activeSchoolEmail} for "${block.title}" (${block.startTime}, ${block.durationMins} min) so Power Automate creates it on your school Outlook Calendar?`
        : `Send "${block.title}" (${block.startTime}, ${block.durationMins} min) to your Outlook Calendar Power Automate flow?`,
      confirmLabel: useEmailBridge ? 'Send Sync Email' : 'Push to Outlook',
      onConfirm: async () => {
        if (useEmailBridge) {
          await sendEventEmailToSchool({
            toEmail: activeSchoolEmail,
            subject: `Ekagrata: ${block.title}`,
            start: start.toISOString(),
            end: end.toISOString(),
          });
          showToast(`Sent [CREATE-EVENT] sync email to ${activeSchoolEmail}.`, 'success');
        } else {
          await pushEventToOutlookCalendarWebhook({
            subject: `Ekagrata: ${block.title}`,
            start: start.toISOString(),
            end: end.toISOString(),
          });
          showToast('Sent focus block to School Outlook Calendar.', 'success');
        }
      },
    });
  };

  const handlePushTaskToMicrosoftTodo = (task: TaskItem) => {
    const useEmailBridge = Boolean(googleConnected && activeSchoolEmail);
    setPendingConfirm({
      title: useEmailBridge
        ? 'Send [CREATE-TODO] Sync Email to School To-Do?'
        : 'Push Task to School Microsoft To-Do?',
      description: useEmailBridge
        ? `Send a Gmail message tagged [CREATE-TODO] to ${activeSchoolEmail} for "${task.title}"${task.dueDate ? ` (due ${task.dueDate})` : ''} so Power Automate adds it to Microsoft To-Do?`
        : `Send "${task.title}"${task.dueDate ? ` (due ${task.dueDate})` : ''} to your Microsoft To-Do Power Automate flow?`,
      confirmLabel: useEmailBridge ? 'Send Sync Email' : 'Push to To-Do',
      onConfirm: async () => {
        if (useEmailBridge) {
          await sendTodoEmailToSchool({
            toEmail: activeSchoolEmail,
            title: task.title,
            dueDate: task.dueDate,
            notes: task.notes,
          });
          showToast(`Sent [CREATE-TODO] sync email to ${activeSchoolEmail}.`, 'success');
        } else {
          await pushTaskToMicrosoftTodoWebhook({
            title: task.title,
            dueDate: task.dueDate,
            notes: task.notes,
          });
          showToast('Sent task to School Microsoft To-Do.', 'success');
        }
      },
    });
  };

  const handleSendTestTodoEmail = (toEmail: string) => {
    setPendingConfirm({
      title: 'Send Test [CREATE-TODO] Email?',
      description: `Send a test JSON email tagged [CREATE-TODO] from your Gmail to ${toEmail} to verify your school Power Automate To-Do flow?`,
      confirmLabel: 'Send Test Email',
      onConfirm: async () => {
        await sendTodoEmailToSchool({
          toEmail,
          title: 'Aranya Email Sync Test',
          dueDate: getTodayKey(),
        });
        showToast(`Sent test [CREATE-TODO] email to ${toEmail}.`, 'success');
      },
    });
  };

  const handlePromoteTriageToTask = async (item: ExternalTriageItem) => {
    if (!user) return;
    await createTask(user.uid, {
      title: item.title,
      notes: item.snippet,
      horizon: 'today',
      pillar: item.source === 'canvas' ? 'Vidya' : 'Karma',
      dueDate: item.source === 'canvas' ? item.timestampIso.slice(0, 10) : undefined,
      externalRef: {
        source: item.source === 'outlook-mail' ? 'outlook' : item.source,
        externalId: item.id,
        url: item.url,
        courseLabel: item.subtitle,
      },
    });
    const nextReleased = [...(profile?.releasedTriageIds || []), `${item.source}:${item.id}`];
    await updateReleasedTriageIds(user.uid, nextReleased);
    showToast(`Promoted "${item.title}" to Today’s tasks.`, 'success');
  };

  const handlePromoteTriageToNote = async (item: ExternalTriageItem) => {
    if (!user) return;
    await createNote(user.uid, {
      title: item.title,
      collection: item.source === 'canvas' ? 'Course Notes' : 'Meetings',
      content: `Source: ${item.source} (${item.subtitle})\n${item.url ? `Link: ${item.url}\n` : ''}\n${item.snippet || ''}`,
    });
    const nextReleased = [...(profile?.releasedTriageIds || []), `${item.source}:${item.id}`];
    await updateReleasedTriageIds(user.uid, nextReleased);
    setActiveNav('notes');
    showToast('Converted triage item into a Note.', 'success');
  };

  const handleReleaseTriage = async (itemKey: string) => {
    if (!user || !profile) return;
    const prev = profile.releasedTriageIds || [];
    await updateReleasedTriageIds(user.uid, [...prev, itemKey]);
    showToast('Neti Neti — released from queue.', 'default', async () => {
      await updateReleasedTriageIds(user.uid, prev);
    });
  };

  const handleCompleteFocusBlock = async (block: FocusBlock, elapsedMins: number) => {
    if (!user) return;
    await updateFocusBlockStatus(user.uid, block.id, 'completed', false);
    if (block.linkedTaskId) {
      const task = tasks.find((t) => t.id === block.linkedTaskId);
      if (task) {
        await addTaskFocusMinutes(user.uid, task.id, task.focusMinutesLogged + elapsedMins);
      }
    }
    if (block.linkedGoalId) {
      const goal = goals.find((g) => g.id === block.linkedGoalId);
      if (goal) {
        await updateGoalEffortBlocks(user.uid, goal.id, goal.completedFocusBlocks + 1);
      }
    }
    if (block.linkedCourseId) {
      const course = courses.find((c) => c.id === block.linkedCourseId);
      if (course) {
        await updateCourseStudyMinutes(user.uid, course.id, course.studyMinutesLogged + elapsedMins);
      }
    }
    showToast(`Logged ${elapsedMins}m Ekagrata block.`, 'success');
  };

  const handleOpenCourseNotebook = async (course: CourseItem) => {
    if (!user) return;
    const existing = notebooks.find((n) => n.linkedCourseId === course.id);
    if (existing) {
      setSelectedNotebookId(existing.id);
      setActiveNav('notebook');
      return;
    }
    const courseNotes = notes.filter((n) => n.linkedCourseId === course.id);
    const syllabusSource = {
      id: makeSafeId('src'),
      kind: 'course' as const,
      refId: course.id,
      title: `${course.code ? `${course.code} · ` : ''}${course.title} Syllabus`,
      content: `Course: ${course.title}\nModules:\n${
        course.modules.map((m) => `- [${m.completed ? 'x' : ' '}] ${m.title}`).join('\n') ||
        'No modules yet.'
      }`,
      enabled: true,
    };
    const noteSources = courseNotes.slice(0, 10).map((n) => ({
      id: makeSafeId('src'),
      kind: 'note' as const,
      refId: n.id,
      title: n.title,
      content: n.content || '(Empty note)',
      enabled: true,
    }));
    const nbId = await createNotebook(user.uid, {
      title: course.code ? `${course.code} · ${course.title}` : course.title,
      pillar: course.pillar,
      linkedCourseId: course.id,
      sources: [syllabusSource, ...noteSources],
    });
    setSelectedNotebookId(nbId);
    setActiveNav('notebook');
    showToast('Opened grounded Gemini Notebook for this course.', 'success');
  };

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeNav) || NAV_ITEMS[0];

  // --- Loading Gate ---
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F4EC] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <BinduMark size={24} className="text-[#A84B2F] mx-auto" />
          <p className="text-sm text-[#5E635C]">Opening Aranya...</p>
        </div>
      </div>
    );
  }

  // --- Calm Scholarly Sign-In Screen ---
  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F7F4EC] text-[#1E221F] flex flex-col justify-between p-6 md:p-12">
        <CanopyEntranceOverlay variant="signin" />
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <span className="font-editorial text-xl font-medium tracking-tight text-[#1E221F]">
            Aranya
          </span>
          <span className="font-devanagari text-xs text-[#5E635C]">अरण्य · Study & Intention</span>
        </header>

        <main className="max-w-2xl w-full mx-auto py-16 space-y-8 text-center">
          <div className="space-y-4">
            <div className="flex justify-center">
              <BinduMark size={26} className="text-[#A84B2F]" />
            </div>
            <h1 className="font-editorial text-4xl md:text-5xl font-medium tracking-tight text-[#1E221F]">
              A quiet forest workspace for deep work, study, and deliberate living.
            </h1>
            <p className="text-base text-[#5E635C] leading-relaxed max-w-xl mx-auto">
              Unify your Google Suite, Outlook, Microsoft To-Do, Canvas coursework, personal notes, multi-horizon planning, and Gemini research notebooks in one calm, cloud-synced sanctuary.
            </p>
          </div>

          <LotusDivider className="max-w-xs mx-auto" />

          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn()}
              className="gsi-material-button"
            >
              <span className="gsi-material-button-icon">
                <GoogleLogoSvg />
              </span>
              <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
            <p className="text-xs text-[#5E635C]">
              Signs into Firebase Cloud Sync and connects Google Calendar, Tasks, Drive, and Gmail.
            </p>
            {authError && <p className="text-xs text-[#B03A3A] mt-1">{authError}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 text-left">
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-1.5">
              <p className="text-xs font-medium text-[#A84B2F]">Sankalpa & Ekagrata</p>
              <p className="text-sm font-medium text-[#1E221F]">Three resolves, undivided blocks</p>
              <p className="text-xs text-[#5E635C] leading-relaxed">
                Lock in 3 daily intentions and collapse the UI into a distraction-free Bindu timer.
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-1.5">
              <p className="text-xs font-medium text-[#2D4A3E]">Abhyasa & Viveka</p>
              <p className="text-sm font-medium text-[#1E221F]">Courses, skills & life wisdom</p>
              <p className="text-xs text-[#5E635C] leading-relaxed">
                Track Canvas coursework alongside spaced-resurfacing personal lessons and reflections.
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 space-y-1.5">
              <p className="text-xs font-medium text-[#2D4A3E]">Gemini Studio</p>
              <p className="text-sm font-medium text-[#1E221F]">Grounded research notebooks</p>
              <p className="text-xs text-[#5E635C] leading-relaxed">
                Query your own notes with inline citations, study guides, outlines, and flashcards.
              </p>
            </div>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[#5E635C]">
          Private by design · Per-user encrypted cloud workspace
        </footer>
      </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-[#F7F4EC] text-[#1E221F] flex">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden md:flex md:flex-col w-[248px] shrink-0 bg-[#EFEAE0] border-r border-[#E2DBD0] min-h-screen sticky top-0 h-screen justify-between">
        <div className="p-5 space-y-7">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveNav('today')}
            className="flex items-center gap-2.5 text-left group"
          >
            <BinduMark size={18} className="text-[#A84B2F]" />
            <span className="font-editorial text-xl font-medium tracking-tight text-[#1E221F]">
              Aranya
            </span>
          </button>

          {/* Primary Navigation */}
          <nav className="space-y-1" aria-label="Primary workspace navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`relative w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    active
                      ? 'text-[#1E221F] font-medium'
                      : 'text-[#5E635C] hover:text-[#1E221F] hover:bg-[#E2DBD0]/55'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active-pill"
                      transition={ARANYA_SPRING}
                      className="absolute inset-0 bg-[#E5EFE9] rounded-lg"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5 whitespace-nowrap">
                    <Icon className={`w-4 h-4 ${active ? 'text-[#2D4A3E]' : 'text-[#5E635C]'}`} />
                    {item.label}
                  </span>
                  {showDevanagari && (
                    <span className="relative z-10 font-devanagari text-[11px] text-[#5E635C]/75">
                      {item.devanagari}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quiet Sidebar Footer */}
        <div className="p-4 border-t border-[#E2DBD0] space-y-3">
          {!googleToken && (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn(true)}
              className="w-full px-3 py-2 text-xs font-medium text-[#2D4A3E] bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors text-left"
            >
              Reconnect Google Suite
            </button>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#1E221F] truncate">
                {user.displayName || 'Scholar'}
              </p>
              <p className="text-[11px] text-[#5E635C] truncate">{user.email}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#1E221F]/35"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#EFEAE0] border-r border-[#E2DBD0] p-5 flex flex-col justify-between z-50">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <span className="font-editorial text-xl font-medium">Aranya</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation"
                  className="p-1.5 text-[#5E635C]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveNav(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm ${
                        active
                          ? 'bg-[#E5EFE9] text-[#1E221F] font-medium'
                          : 'text-[#5E635C]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        {item.label}
                      </span>
                      {showDevanagari && (
                        <span className="font-devanagari text-[11px]">{item.devanagari}</span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Strict 1-Row Top Bar (Breadcrumb | Focus + Quick Add) */}
        <header className="h-14 px-5 md:px-8 border-b border-[#E2DBD0] bg-[#F7F4EC]/90 backdrop-blur-xs sticky top-0 z-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="md:hidden p-1.5 text-[#5E635C] hover:text-[#1E221F] rounded-md"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#5E635C] truncate">
              <span className="whitespace-nowrap">Aranya</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-[#1E221F] whitespace-nowrap">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setFocusOverlay({ open: true, block: null })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A84B2F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#F6E9E4]/65 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Focus className="w-3.5 h-3.5" />
              Ekagrata Focus
            </button>
            <button
              type="button"
              onClick={() => setShowQuickAdd(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Quick Add
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 w-full max-w-[1240px] mx-auto px-5 md:px-8 pt-7">
          <AnimatePresence mode="wait">
          {activeNav === 'today' && (
            <PageTransition key="today">
            <TodayView
              profile={profile}
              todayKey={todayKey}
              todayLog={todayLog}
              tasks={tasks}
              focusBlocks={focusBlocks}
              goals={goals}
              courses={courses}
              lifeLessons={lifeLessons}
              importedEvents={importedEvents}
              externalEvents={feed?.events || []}
              externalTasks={feed?.tasks || []}
              externalTriage={feed?.triage || []}
              googleConnected={googleConnected}
              powerAutomateTodoConfigured={canSendSchoolTodo}
              powerAutomateCalendarConfigured={canSendSchoolEvent}
              isSyncingExternal={integrationsQuery.isFetching}
              onToggleBannerCollapse={() =>
                updateProfilePreferences(user.uid, {
                  morningBannerCollapsed: !(profile?.morningBannerCollapsed ?? false),
                })
              }
              onToggleHabit={(habitId) =>
                toggleDailyHabit(user.uid, todayKey, todayLog, habitId)
              }
              onToggleSankalpa={handleToggleSankalpa}
              onTogglePersonalTask={handleTogglePersonalTask}
              onUpdateTask={async (taskId, patch) => {
                await updateTaskDetails(user.uid, taskId, patch);
                showToast('Task updated.', 'success');
              }}
              onDeleteTask={async (taskId) => {
                await deleteTask(user.uid, taskId);
                showToast('Task deleted.');
              }}
              onQuickAddTask={async (title, pillar) => {
                await createTask(user.uid, { title, pillar, horizon: 'today' });
                showToast('Task added to Today.', 'success');
              }}
              onQuickAddFocusBlock={async (title, startTime, durationMins) => {
                await createFocusBlock(user.uid, { title, startTime, durationMins, dateKey: todayKey });
                showToast('Focus block scheduled.', 'success');
              }}
              onPushBlockToGoogleCal={handlePushBlockToGoogleCal}
              onPushBlockToOutlookCal={handlePushBlockToOutlookCal}
              onPushTaskToMicrosoftTodo={handlePushTaskToMicrosoftTodo}
              onLaunchFocusBlock={(block) => setFocusOverlay({ open: true, block })}
              onStartQuickFocusForTask={async (task) => {
                const nowTime = new Date().toTimeString().slice(0, 5);
                const id = await createFocusBlock(user.uid, {
                  title: task.title,
                  dateKey: todayKey,
                  startTime: nowTime,
                  durationMins: 90,
                  linkedTaskId: task.id,
                  linkedGoalId: task.goalId,
                  linkedCourseId: task.courseId,
                });
                setFocusOverlay({
                  open: true,
                  block: {
                    id,
                    ownerId: user.uid,
                    title: task.title,
                    dateKey: todayKey,
                    startTime: nowTime,
                    durationMins: 90,
                    status: 'active',
                    linkedTaskId: task.id,
                    linkedGoalId: task.goalId,
                    linkedCourseId: task.courseId,
                    resetBreakCompleted: false,
                  },
                });
              }}
              onPromoteExternalTask={handlePromoteExternalTask}
              onToggleExternalTask={handleToggleExternalTask}
              onPromoteTriageToTask={handlePromoteTriageToTask}
              onPromoteTriageToNote={handlePromoteTriageToNote}
              onReleaseTriage={handleReleaseTriage}
              onOpenSandhya={() => setShowSandhya(true)}
            />
            </PageTransition>
          )}

          {activeNav === 'planning' && (
            <PageTransition key="planning">
            <PlanningView
              showDevanagari={showDevanagari}
              todayKey={todayKey}
              tasks={tasks}
              focusBlocks={focusBlocks}
              goals={goals}
              courses={courses}
              externalEvents={feed?.events || []}
              onToggleTask={handleTogglePersonalTask}
              onScheduleTaskDay={async (taskId, dayKey) => {
                await updateTaskSchedule(
                  user.uid,
                  taskId,
                  dayKey === todayKey ? 'today' : 'week',
                  dayKey,
                  dayKey
                );
                showToast(`Due date moved to ${dayKey}.`, 'success');
              }}
              onUpdateTask={async (taskId, patch) => {
                await updateTaskDetails(user.uid, taskId, patch);
                showToast('Task updated.', 'success');
              }}
              onDeleteTask={async (taskId) => {
                await deleteTask(user.uid, taskId);
                showToast('Task deleted.');
              }}
              onCreateGoal={async (input) => {
                await createGoal(user.uid, input);
                showToast('Objective created.', 'success');
              }}
              onUpdateGoalMilestones={(goalId, milestones, status) =>
                updateGoalMilestones(user.uid, goalId, milestones, status)
              }
              onIncrementGoalEffort={async (goal) => {
                await updateGoalEffortBlocks(user.uid, goal.id, goal.completedFocusBlocks + 1);
                showToast('Logged +1 Effort Block (Nishkama Karma).', 'success');
              }}
              onDeleteGoal={async (goalId) => {
                await deleteGoal(user.uid, goalId);
                showToast('Objective removed.');
              }}
              onStartFocusForGoal={async (goal) => {
                const nowTime = new Date().toTimeString().slice(0, 5);
                const id = await createFocusBlock(user.uid, {
                  title: goal.title,
                  dateKey: todayKey,
                  startTime: nowTime,
                  durationMins: 90,
                  linkedGoalId: goal.id,
                });
                setFocusOverlay({
                  open: true,
                  block: {
                    id,
                    ownerId: user.uid,
                    title: goal.title,
                    dateKey: todayKey,
                    startTime: nowTime,
                    durationMins: 90,
                    status: 'active',
                    linkedGoalId: goal.id,
                    resetBreakCompleted: false,
                  },
                });
              }}
            />
            </PageTransition>
          )}

          {activeNav === 'study' && (
            <PageTransition key="study">
            <StudyWisdomView
              showDevanagari={showDevanagari}
              courses={courses}
              lifeLessons={lifeLessons}
              notes={notes}
              canvasCourses={feed?.canvasCourses || []}
              canvasTasks={(feed?.tasks || []).filter((t) => t.source === 'canvas')}
              onCreateCourse={async (input) => {
                await createCourse(user.uid, input);
                showToast(`Added "${input.title}".`, 'success');
              }}
              onUpdateCourseModules={(courseId, modules) =>
                updateCourseModules(user.uid, courseId, modules)
              }
              onDeleteCourse={async (courseId) => {
                await deleteCourse(user.uid, courseId);
                showToast('Study track removed.');
              }}
              onStartFocusForCourse={async (course) => {
                const nowTime = new Date().toTimeString().slice(0, 5);
                const id = await createFocusBlock(user.uid, {
                  title: `Study: ${course.code ? `${course.code} · ` : ''}${course.title}`,
                  dateKey: todayKey,
                  startTime: nowTime,
                  durationMins: 90,
                  linkedCourseId: course.id,
                });
                setFocusOverlay({
                  open: true,
                  block: {
                    id,
                    ownerId: user.uid,
                    title: `Study: ${course.code ? `${course.code} · ` : ''}${course.title}`,
                    dateKey: todayKey,
                    startTime: nowTime,
                    durationMins: 90,
                    status: 'active',
                    linkedCourseId: course.id,
                    resetBreakCompleted: false,
                  },
                });
              }}
              onOpenCourseNotebook={handleOpenCourseNotebook}
              onCreateLesson={async (input) => {
                await createLifeLesson(user.uid, input);
                showToast('Saved to Viveka Life Lessons.', 'success');
              }}
              onReviewLesson={async (lesson) => {
                await reviewLifeLesson(user.uid, lesson.id, lesson.revisitIntervalDays);
                showToast(`Marked reflected · next revisit in ${lesson.revisitIntervalDays} days.`, 'success');
              }}
              onTogglePinLesson={async (lesson) => {
                await togglePinLifeLesson(user.uid, lesson.id, !lesson.pinned);
                showToast(
                  lesson.pinned ? 'Unpinned from Morning Banner.' : 'Pinned to Morning Banner.'
                );
              }}
              onDeleteLesson={async (lessonId) => {
                await deleteLifeLesson(user.uid, lessonId);
                showToast('Life lesson removed.');
              }}
            />
            </PageTransition>
          )}

          {activeNav === 'notes' && (
            <PageTransition key="notes">
            <NotesView
              showDevanagari={showDevanagari}
              notes={notes}
              courses={courses}
              goals={goals}
              lifeLessons={lifeLessons}
              driveFiles={feed?.driveFiles || []}
              googleConnected={Boolean(feed?.health.google.connected)}
              onCreateNote={(input) => createNote(user.uid, input)}
              onCreateNotesBatch={(inputs) => createNotesBatch(user.uid, inputs)}
              onUpdateNote={(noteId, patch) => updateNote(user.uid, noteId, patch)}
              onDeleteNote={async (noteId) => {
                await deleteNote(user.uid, noteId);
                showToast('Note deleted.');
              }}
              onLogCourseStudyMinutes={async (courseId, mins) => {
                const course = courses.find((c) => c.id === courseId);
                if (!course) return;
                await updateCourseStudyMinutes(
                  user.uid,
                  course.id,
                  course.studyMinutesLogged + mins
                );
                showToast(
                  `Logged ${mins}m active-recall study to ${course.code || course.title}.`,
                  'success'
                );
              }}
              onPromoteActionToTask={async ({ title, note }) => {
                const linkedCourse = courses.find((c) => c.id === note.linkedCourseId);
                const linkedGoal = goals.find((g) => g.id === note.linkedGoalId);
                const inferredPillar: LifePillar =
                  linkedCourse?.pillar ||
                  linkedGoal?.pillar ||
                  (note.collection === 'Ventures & Work' || note.collection === 'Meetings'
                    ? 'Karma'
                    : note.collection === 'Operating Principles'
                      ? 'Atman'
                      : 'Vidya');
                await createTask(user.uid, {
                  title,
                  horizon: 'today',
                  pillar: inferredPillar,
                  courseId: note.linkedCourseId || undefined,
                  goalId: note.linkedGoalId || undefined,
                  notes: `Harvested from Note: ${note.title}`,
                });
                showToast(`Promoted "${title.slice(0, 44)}" to Today.`, 'success');
              }}
              onDistillToLesson={async ({ insight, note }) => {
                const firstPhrase = insight
                  .replace(/^>[ \t]*/gm, '')
                  .replace(/\*\*/g, '')
                  .split(/[.!?\n]/)[0]
                  ?.trim();
                const lessonTitle =
                  (firstPhrase && firstPhrase.length >= 6 ? firstPhrase : note.title).slice(0, 140);
                const inferredPillar: LifePillar =
                  note.collection === 'Operating Principles' || note.collection === 'Essays & Drafts'
                    ? 'Atman'
                    : note.collection === 'Course Notes'
                      ? 'Vidya'
                      : 'Karma';
                const lessonId = await createLifeLesson(user.uid, {
                  title: lessonTitle,
                  insight,
                  context: `Distilled from Note · ${note.title}`,
                  pillar: inferredPillar,
                  revisitIntervalDays: 30,
                });
                await updateNote(user.uid, note.id, { linkedLessonId: lessonId });
                showToast('Distilled selection into Viveka Life Lessons.', 'success');
              }}
              onOpenNoteInNotebook={async (note, liveTitle, liveContent) => {
                const resolvedTitle = liveTitle.trim() || note.title;
                const resolvedContent = liveContent || note.content || '(Empty note)';
                const existing = notebooks.find(
                  (nb) =>
                    nb.sources.some((s) => s.refId === note.id) ||
                    (Boolean(note.linkedCourseId) && nb.linkedCourseId === note.linkedCourseId)
                );
                if (existing) {
                  const hasNoteSrc = existing.sources.some((s) => s.refId === note.id);
                  const nextSources = hasNoteSrc
                    ? existing.sources.map((s) =>
                        s.refId === note.id
                          ? { ...s, title: resolvedTitle, content: resolvedContent, enabled: true }
                          : s
                      )
                    : [
                        ...existing.sources,
                        {
                          id: makeSafeId('src'),
                          kind: 'note' as const,
                          refId: note.id,
                          title: resolvedTitle,
                          content: resolvedContent,
                          enabled: true,
                        },
                      ];
                  await updateNotebookSources(user.uid, existing.id, nextSources);
                  setSelectedNotebookId(existing.id);
                  setActiveNav('notebook');
                  showToast(`Synced "${resolvedTitle}" into Gemini Notebook.`, 'success');
                  return;
                }
                const nbId = await createNotebook(user.uid, {
                  title: resolvedTitle,
                  pillar: note.collection === 'Course Notes' ? 'Vidya' : 'Karma',
                  linkedCourseId: note.linkedCourseId || undefined,
                  sources: [
                    {
                      id: makeSafeId('src'),
                      kind: 'note',
                      refId: note.id,
                      title: resolvedTitle,
                      content: resolvedContent,
                      enabled: true,
                    },
                  ],
                });
                setSelectedNotebookId(nbId);
                setActiveNav('notebook');
                showToast('Opened grounded Gemini Notebook for this note.', 'success');
              }}
            />
            </PageTransition>
          )}

          {activeNav === 'notebook' && (
            <PageTransition key="notebook">
            <NotebookChatView
              showDevanagari={showDevanagari}
              notebooks={notebooks}
              aiChats={aiChats}
              notes={notes}
              courses={courses}
              lifeLessons={lifeLessons}
              goals={goals}
              tasks={tasks}
              sankalpaIds={profile?.sankalpaIds || []}
              externalTriage={feed?.triage || []}
              driveFiles={feed?.driveFiles || []}
              googleConnected={Boolean(feed?.health.google.connected)}
              selectedNotebookId={selectedNotebookId}
              onSelectNotebookId={setSelectedNotebookId}
              onCreateNotebook={(title) => createNotebook(user.uid, { title })}
              onUpdateNotebookSources={(id, sources) =>
                updateNotebookSources(user.uid, id, sources)
              }
              onUpdateNotebookMessages={(id, messages) =>
                updateNotebookMessages(user.uid, id, messages)
              }
              onUpdateNotebookArtifacts={(id, artifacts) =>
                updateNotebookArtifacts(user.uid, id, artifacts)
              }
              onDeleteNotebook={async (id) => {
                await deleteNotebook(user.uid, id);
                showToast('Notebook deleted.');
              }}
              onSaveArtifactAsNote={async (title, content, collection) => {
                await createNote(user.uid, { title, content, collection });
                showToast(`Saved "${title}" to Notes.`, 'success');
              }}
              onCreateTaskFromChat={async (title) => {
                await createTask(user.uid, { title, pillar: 'Vidya', horizon: 'today' });
                showToast(`Created task "${title.slice(0, 40)}..."`, 'success');
              }}
              onCreateChat={(title) => createAiChat(user.uid, title, true)}
              onUpdateChatMessages={(id, messages, title) =>
                updateAiChatMessages(user.uid, id, messages, title)
              }
              onToggleChatContext={(id, include) =>
                updateAiChatContextFlag(user.uid, id, include)
              }
              onDeleteChat={async (id) => {
                await deleteAiChat(user.uid, id);
                showToast('Chat thread deleted.');
              }}
              onNotify={(msg, tone) => showToast(msg, tone)}
            />
            </PageTransition>
          )}

          {activeNav === 'integrations' && (
            <PageTransition key="integrations">
            <IntegrationsView
              user={user}
              profile={profile}
              feed={feed}
              feedError={
                integrationsQuery.error instanceof Error
                  ? integrationsQuery.error.message
                  : undefined
              }
              authError={authError}
              signingIn={signingIn}
              hasGoogleToken={Boolean(googleToken)}
              isFetching={integrationsQuery.isFetching}
              emailSyncRunning={emailSyncRunning}
              importedEvents={importedEvents}
              activeSchoolEmail={activeSchoolEmail}
              onRefreshFeed={() => void integrationsQuery.refetch()}
              onReconnectGoogle={() => handleGoogleSignIn(true)}
              onSaveSchoolSyncEmail={(email) => updateSchoolSyncEmail(user.uid, email)}
              onRunEmailSyncNow={handleRunEmailSyncNow}
              onSendTestTodoEmail={handleSendTestTodoEmail}
              onSaveImportedEvents={(evs) => saveImportedEvents(user.uid, evs)}
              onToggleDevanagari={(show) =>
                updateProfilePreferences(user.uid, { showDevanagari: show })
              }
              onSignOut={signOutAranya}
              onNotify={(msg, tone) => showToast(msg, tone)}
            />
            </PageTransition>
          )}
          </AnimatePresence>
        </main>
      </div>

      {/* Ekagrata Full-Screen Deep Focus Overlay */}
      {focusOverlay.open && (
        <EkagrataFocusMode
          activeBlock={focusOverlay.block}
          tasks={tasks}
          goals={goals}
          courses={courses}
          showDevanagari={showDevanagari}
          onStartAdHocBlock={async (params) => {
            const nowTime = new Date().toTimeString().slice(0, 5);
            const id = await createFocusBlock(user.uid, {
              title: params.title,
              dateKey: todayKey,
              startTime: nowTime,
              durationMins: params.durationMins,
              linkedTaskId: params.linkedTaskId,
              linkedGoalId: params.linkedGoalId,
              linkedCourseId: params.linkedCourseId,
            });
            return {
              id,
              ownerId: user.uid,
              title: params.title,
              dateKey: todayKey,
              startTime: nowTime,
              durationMins: params.durationMins,
              status: 'active',
              linkedTaskId: params.linkedTaskId,
              linkedGoalId: params.linkedGoalId,
              linkedCourseId: params.linkedCourseId,
              resetBreakCompleted: false,
            };
          }}
          onCompleteBlock={handleCompleteFocusBlock}
          onAcknowledgeResetBreak={(blockId) => acknowledgeResetBreak(user.uid, blockId)}
          onClose={() => setFocusOverlay({ open: false, block: null })}
        />
      )}

      {/* Sandhya Evening Closing Ritual Modal */}
      {showSandhya && (
        <SandhyaModal
          dateKey={todayKey}
          sankalpas={(profile?.sankalpaIds || [])
            .map((id) => tasks.find((t) => t.id === id))
            .filter((t): t is TaskItem => Boolean(t))}
          todayLog={todayLog}
          showDevanagari={showDevanagari}
          onSaveReflection={async (reflection, gratitude, saveAsLesson) => {
            await saveSandhyaReflection(user.uid, todayKey, todayLog, reflection, gratitude);
            if (saveAsLesson) {
              await createLifeLesson(user.uid, {
                title: saveAsLesson.title,
                insight: reflection,
                context: `Evening Sandhya · ${todayKey}`,
                pillar: saveAsLesson.pillar as LifePillar,
                revisitIntervalDays: 30,
              });
            }
            showToast('Evening Sandhya recorded. Rest well.', 'success');
          }}
          onClose={() => setShowSandhya(false)}
        />
      )}

      {/* Global Quick Add Modal */}
      {showQuickAdd && (
        <QuickAddModal
          goals={goals}
          courses={courses}
          powerAutomateTodoConfigured={canSendSchoolTodo}
          powerAutomateCalendarConfigured={canSendSchoolEvent}
          onCreateTask={async ({ pushToMicrosoftTodo, ...input }) => {
            const taskId = await createTask(user.uid, input);
            showToast('Task saved.', 'success');
            if (pushToMicrosoftTodo) {
              handlePushTaskToMicrosoftTodo({
                id: taskId,
                ownerId: user.uid,
                title: input.title,
                status: 'todo',
                horizon: input.horizon,
                pillar: input.pillar,
                dueDate: input.dueDate,
                goalId: input.goalId,
                courseId: input.courseId,
                focusMinutesLogged: 0,
              });
            }
          }}
          onCreateBlock={async ({ pushToOutlookCalendar, ...input }) => {
            const blockId = await createFocusBlock(user.uid, input);
            showToast('Focus block scheduled.', 'success');
            if (pushToOutlookCalendar) {
              handlePushBlockToOutlookCal({
                id: blockId,
                ownerId: user.uid,
                title: input.title,
                dateKey: input.dateKey,
                startTime: input.startTime,
                durationMins: input.durationMins,
                status: 'scheduled',
                linkedGoalId: input.linkedGoalId,
                linkedCourseId: input.linkedCourseId,
                resetBreakCompleted: false,
              });
            }
          }}
          onCreateGoal={async (input) => {
            await createGoal(user.uid, input);
            showToast('Goal created.', 'success');
          }}
          onCreateCourse={async (input) => {
            await createCourse(user.uid, input);
            showToast('Track added.', 'success');
          }}
          onCreateLesson={async (input) => {
            await createLifeLesson(user.uid, input);
            showToast('Life lesson saved.', 'success');
          }}
          onCreateNote={async (input) => {
            await createNote(user.uid, input);
            showToast('Note created.', 'success');
          }}
          onClose={() => setShowQuickAdd(false)}
        />
      )}

      {/* Explicit Confirmation Modal for External Account Mutations */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 bg-[#1E221F]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={pendingConfirm.title}
        >
          <div className="max-w-md w-full bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-4">
            <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
              {pendingConfirm.title}
            </h2>
            <p className="text-sm text-[#5E635C] leading-relaxed">{pendingConfirm.description}</p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await pendingConfirm.onConfirm();
                    setPendingConfirm(null);
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'External update failed',
                      'error'
                    );
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`px-4 py-2 text-xs font-medium text-[#FFFDF9] rounded-lg whitespace-nowrap disabled:opacity-60 ${
                  pendingConfirm.destructive
                    ? 'bg-[#B03A3A] hover:bg-[#932D2D]'
                    : 'bg-[#2D4A3E] hover:bg-[#223A30]'
                }`}
              >
                {confirmBusy ? 'Updating...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quiet Bottom-Right Toast with 5-second Undo */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.message}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={ARANYA_SPRING}
            className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#1E221F] text-[#FFFDF9] px-4 py-3 rounded-xl shadow-lg flex items-center justify-between gap-4 text-xs"
            role="status"
            aria-live="polite"
          >
            <span>{toast.message}</span>
            {toast.undoAction && (
              <button
                type="button"
                onClick={async () => {
                  const fn = toast.undoAction;
                  setToast(null);
                  if (fn) await fn();
                }}
                className="font-semibold text-[#E5EFE9] hover:underline whitespace-nowrap"
              >
                Undo
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
