import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  LogOut,
  RefreshCw,
  Upload,
  AlertCircle,
  Mail,
  Send,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  ImportedEvent,
  IntegrationsFeedResponse,
  UserProfile,
} from '../types/aranya';
import { parseIcsTextOnServer } from '../lib/api';
import { SamyogaTopology, type ProviderNodeId } from '../components/dynamics/SamyogaTopology';

interface IntegrationsViewProps {
  user: User;
  profile: UserProfile | null;
  feed?: IntegrationsFeedResponse;
  feedError?: string;
  authError?: string | null;
  signingIn?: boolean;
  hasGoogleToken: boolean;
  isFetching: boolean;
  emailSyncRunning: boolean;
  importedEvents: ImportedEvent[];
  activeSchoolEmail: string;
  onRefreshFeed: () => void;
  onReconnectGoogle: () => Promise<void>;
  onSaveSchoolSyncEmail: (email: string) => Promise<void>;
  onRunEmailSyncNow: (forceRescan?: boolean) => Promise<void>;
  onSendTestTodoEmail: (toEmail: string) => void;
  onSaveImportedEvents: (
    events: {
      title: string;
      source: 'canvas-ics' | 'outlook-ics' | 'ics';
      startIso: string;
      endIso: string;
      location?: string;
      description?: string;
    }[]
  ) => Promise<number>;
  onToggleDevanagari: (show: boolean) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string, tone?: 'default' | 'success' | 'error') => void;
}

const CALENDAR_INBOUND_JSON = `{
  "source": "outlook_calendar",
  "action": "@{triggerOutputs()?['body/ActionType']}",
  "id": "@{triggerOutputs()?['body/id']}",
  "subject": "@{triggerOutputs()?['body/subject']}",
  "start": "@{triggerOutputs()?['body/start']}",
  "end": "@{triggerOutputs()?['body/end']}"
}`;

const TODO_INBOUND_JSON = `{
  "source": "microsoft_todo",
  "action": "updated",
  "id": "@{triggerOutputs()?['body/id']}",
  "title": "@{triggerOutputs()?['body/title']}",
  "status": "@{triggerOutputs()?['body/status']}",
  "dueDate": "@{triggerOutputs()?['body/dueDateTime']?['dateTime']}"
}`;

const TODO_OUTBOUND_SCHEMA = `{
  "title": "Finish lab report",
  "dueDate": "2026-12-01T17:00:00Z"
}`;

const CALENDAR_OUTBOUND_SCHEMA = `{
  "subject": "Ekagrata: Deep Work Block",
  "start": "2026-12-01T14:00:00Z",
  "end": "2026-12-01T15:30:00Z"
}`;

export function IntegrationsView({
  user,
  profile,
  feed,
  feedError,
  authError,
  signingIn,
  hasGoogleToken,
  isFetching,
  emailSyncRunning,
  importedEvents,
  activeSchoolEmail,
  onRefreshFeed,
  onReconnectGoogle,
  onSaveSchoolSyncEmail,
  onRunEmailSyncNow,
  onSendTestTodoEmail,
  onSaveImportedEvents,
  onToggleDevanagari,
  onSignOut,
  onNotify,
}: IntegrationsViewProps) {
  const showDevanagari = profile?.showDevanagari ?? true;
  const [icsImporting, setIcsImporting] = useState(false);
  const [showFlowTemplates, setShowFlowTemplates] = useState(false);
  const [schoolEmailInput, setSchoolEmailInput] = useState(activeSchoolEmail);
  const [savingEmail, setSavingEmail] = useState(false);
  const [selectedNode, setSelectedNode] = useState<ProviderNodeId | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSchoolEmailInput(activeSchoolEmail);
  }, [activeSchoolEmail]);

  const emailBridge = feed?.setupInfo.microsoftEmailBridge;
  const googleConnected = Boolean(feed?.health.google.connected);
  const gmailReceiver = emailBridge?.gmailReceiverEmail || user.email || 'your-gmail@gmail.com';

  const handleSaveSchoolEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = schoolEmailInput.trim();
    if (trimmed && !/^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/.test(trimmed)) {
      onNotify('Enter a valid school email address (e.g., name@university.edu).', 'error');
      return;
    }
    setSavingEmail(true);
    try {
      await onSaveSchoolSyncEmail(trimmed);
      onNotify(
        trimmed
          ? `Saved ${trimmed} for outbound [CREATE-TODO] & [CREATE-EVENT] sync.`
          : 'Cleared school sync email address.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save school email.', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const ingestIcsFile = async (file: File) => {
    setIcsImporting(true);
    try {
      const text = await file.text();
      const { events } = await parseIcsTextOnServer(text);
      if (events.length === 0) {
        onNotify('No calendar events were found in that .ics file.', 'error');
        return;
      }
      const savedCount = await onSaveImportedEvents(events);
      onNotify(`Imported ${savedCount} events into your unified schedule.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse .ics file', 'error');
    } finally {
      setIcsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleIcsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await ingestIcsFile(file);
  };

  const handleFocusProviderNode = (nodeId: ProviderNodeId) => {
    setSelectedNode(nodeId);
    const el = document.getElementById(`provider-card-${nodeId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    window.setTimeout(() => {
      setSelectedNode((cur) => (cur === nodeId ? null : cur));
    }, 2400);
  };

  const handleCopy = (val: string, label: string) => {
    void navigator.clipboard.writeText(val);
    onNotify(`Copied ${label} to clipboard.`, 'success');
  };

  const formatSyncTime = (iso?: string, fallback = 'Waiting for first check') => {
    if (!iso) return fallback;
    try {
      return `Checked ${new Date(iso).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    } catch {
      return 'Synced';
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Connected Software & Workspace Preferences</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">संयोग</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">Integrations</h1>
        </div>

        <button
          type="button"
          onClick={onRefreshFeed}
          disabled={isFetching}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          {isFetching ? 'Syncing...' : 'Refresh All Feeds'}
        </button>
      </div>

      {/* Interactive Samyoga Ecosystem Sync Conduit */}
      <SamyogaTopology
        showDevanagari={showDevanagari}
        googleConnected={googleConnected}
        hasGoogleToken={hasGoogleToken}
        isFetching={isFetching}
        emailSyncRunning={emailSyncRunning}
        icsImporting={icsImporting}
        canvasApiConnected={Boolean(feed?.health.canvas.connected)}
        geminiConnected={Boolean(feed?.health.gemini.connected)}
        outboundReady={Boolean(googleConnected && activeSchoolEmail)}
        selectedNode={selectedNode}
        counts={{
          events: (feed?.events.length ?? 0) + importedEvents.length,
          tasks: feed?.tasks.length ?? 0,
          driveFiles: feed?.driveFiles.length ?? 0,
          bridgeEvents: emailBridge?.syncedEventCount ?? 0,
          bridgeTasks: emailBridge?.syncedTaskCount ?? 0,
          importedIcs: importedEvents.length,
        }}
        onSelectNode={handleFocusProviderNode}
        onRefreshAll={onRefreshFeed}
        onReconnectGoogle={() => void onReconnectGoogle()}
        onRunEmailSync={() => void onRunEmailSyncNow(false)}
        onDropIcsFile={(file) => void ingestIcsFile(file)}
        onTriggerIcsPicker={() => fileInputRef.current?.click()}
      />

      {/* Integrations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Google Suite */}
        <section
          id="provider-card-google"
          className={`bg-[#FFFDF9] border rounded-xl p-6 space-y-4 transition-colors ${
            selectedNode === 'google'
              ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
              : 'border-[#E2DBD0]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-editorial text-xl font-medium">Google Suite</h2>
              <p className="text-xs text-[#5E635C]">
                Google Calendar · Google Tasks · Google Drive · Gmail Read & Send
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                googleConnected
                  ? 'text-[#2E6F40]'
                  : hasGoogleToken && isFetching
                    ? 'text-[#2D4A3E]'
                    : 'text-[#C2851E]'
              }`}
            >
              {googleConnected ? (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Connected
                </>
              ) : hasGoogleToken && isFetching ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Verifying...
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4" /> Reconnect needed
                </>
              )}
            </span>
          </div>

          <p className="text-sm text-[#5E635C] leading-relaxed">
            For security, your Google Workspace access token stays strictly in browser memory (never saved to browser storage or database), so a quick one-click reconnect is needed after a full page reload.
          </p>

          {(feed?.health.google.error || feedError || authError) && (
            <p className="text-xs text-[#B03A3A] bg-[#F6E9E4]/65 border border-[#E2DBD0] rounded-lg px-3 py-2">
              {feed?.health.google.error || feedError || authError}
            </p>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-[#EFEAE0]">
            <span className="text-xs text-[#5E635C] tabular-nums-mono">
              {formatSyncTime(
                feed?.health.google.lastSyncedIso,
                hasGoogleToken ? 'Token active · syncing...' : 'Not connected in this tab'
              )}
            </span>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void onReconnectGoogle()}
              className="px-3.5 py-1.5 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {signingIn
                ? 'Connecting...'
                : googleConnected
                  ? 'Refresh Google Token'
                  : 'Connect Google Suite'}
            </button>
          </div>
        </section>

        {/* Microsoft 365 via Gmail <-> Power Automate Email Sync Bridge */}
        <section
          id="provider-card-microsoft"
          className={`bg-[#FFFDF9] border rounded-xl p-6 space-y-4 transition-colors ${
            selectedNode === 'microsoft'
              ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
              : 'border-[#E2DBD0]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-editorial text-xl font-medium">
                Microsoft 365 · Email Sync Bridge
              </h2>
              <p className="text-xs text-[#5E635C]">
                DLP-Safe Outlook Calendar & To-Do Sync via Gmail ↔ Power Automate
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                googleConnected ? 'text-[#2E6F40]' : 'text-[#C2851E]'
              }`}
            >
              {googleConnected ? (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Polling Active
                </>
              ) : (
                <>
                  <Mail className="w-4 h-4" /> Connect Gmail
                </>
              )}
            </span>
          </div>

          <p className="text-sm text-[#5E635C] leading-relaxed">
            Have Power Automate send JSON emails tagged{' '}
            <code className="font-mono text-xs bg-[#EFEAE0] px-1 py-0.5 rounded">[OUTLOOK-SYNC]</code>{' '}
            to your personal Gmail below. Aranya polls every 60s, parses the JSON, and keeps them out of your Triage inbox:
          </p>

          {/* Inbound Receiver Gmail */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg text-xs tabular-nums-mono">
            <div className="min-w-0">
              <span className="text-[#5E635C] mr-2">Send To:</span>
              <span className="text-[#1E221F] font-medium truncate">{gmailReceiver}</span>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(gmailReceiver, 'Gmail receiver address')}
              className="p-1 text-[#5E635C] hover:text-[#2D4A3E] shrink-0"
              aria-label="Copy Gmail receiver address"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Outbound School Email Address Form */}
          <form onSubmit={handleSaveSchoolEmail} className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5E635C]">
              School Outlook Email (target for outbound [CREATE-TODO] & [CREATE-EVENT])
            </label>
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={schoolEmailInput}
                onChange={(e) => setSchoolEmailInput(e.target.value)}
                placeholder="you@university.edu"
                maxLength={254}
                className="flex-1 px-3 py-2 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
              <button
                type="submit"
                disabled={savingEmail || schoolEmailInput.trim() === activeSchoolEmail}
                className="px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {savingEmail ? 'Saving...' : 'Save Email'}
              </button>
            </div>
          </form>

          {/* Live Worker Telemetry */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="px-3 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg">
              <p className="text-[#5E635C]">Synced Items</p>
              <p className="font-medium text-[#1E221F] mt-0.5 tabular-nums-mono">
                {emailBridge?.syncedEventCount ?? 0} events · {emailBridge?.syncedTaskCount ?? 0} tasks
              </p>
            </div>
            <div className="px-3 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg">
              <p className="text-[#5E635C]">Emails Parsed</p>
              <p className="font-medium text-[#1E221F] mt-0.5 tabular-nums-mono">
                {emailBridge?.processedEmailCount ?? 0} processed
              </p>
            </div>
            <div className="px-3 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg">
              <p className="text-[#5E635C]">Outbound Push</p>
              <p
                className={`font-medium mt-0.5 ${
                  googleConnected && activeSchoolEmail ? 'text-[#2E6F40]' : 'text-[#5E635C]'
                }`}
              >
                {googleConnected && activeSchoolEmail ? 'Ready to Send' : 'Add school email'}
              </p>
            </div>
          </div>

          {emailBridge?.lastError && (
            <p className="text-xs text-[#B03A3A]">{emailBridge.lastError}</p>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFEAE0]">
            <span className="text-xs text-[#5E635C] tabular-nums-mono">
              {formatSyncTime(emailBridge?.lastCheckedIso)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!googleConnected || emailSyncRunning}
                onClick={() => void onRunEmailSyncNow(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${emailSyncRunning ? 'animate-spin' : ''}`} />
                {emailSyncRunning ? 'Scanning Gmail...' : 'Sync [OUTLOOK-SYNC] Now'}
              </button>
              {googleConnected && activeSchoolEmail && (
                <button
                  type="button"
                  onClick={() => onSendTestTodoEmail(activeSchoolEmail)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Test [CREATE-TODO]
                </button>
              )}
            </div>
          </div>

          {/* Expandable Power Automate Email-Bridge Flow Templates */}
          <div className="pt-2 border-t border-[#EFEAE0] space-y-3">
            <button
              type="button"
              onClick={() => setShowFlowTemplates((s) => !s)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2D4A3E] hover:text-[#223A30] whitespace-nowrap"
            >
              {showFlowTemplates ? (
                <>
                  Hide Power Automate Email Templates <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  View Power Automate Email Templates <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>

            {showFlowTemplates && (
              <div className="space-y-3 pt-1">
                {[
                  {
                    label: '1a. School → Aranya · Outlook Calendar (Send an email V2 · Subject: [OUTLOOK-SYNC])',
                    hint: `To: ${gmailReceiver} · Click Code View (</>) in Body and paste:`,
                    body: CALENDAR_INBOUND_JSON,
                  },
                  {
                    label: '1b. School → Aranya · Microsoft To-Do (Send an email V2 · Subject: [OUTLOOK-SYNC])',
                    hint: `To: ${gmailReceiver} · Click Code View (</>) in Body and paste:`,
                    body: TODO_INBOUND_JSON,
                  },
                  {
                    label: '2a. Aranya → School · Create To-Do (When a new email arrives V3 · Subject Filter: [CREATE-TODO])',
                    hint: `From: ${gmailReceiver} · Parse JSON sample payload (Content: Body → Add a to-do V3 → Delete email V2):`,
                    body: TODO_OUTBOUND_SCHEMA,
                  },
                  {
                    label: '2b. Aranya → School · Create Event (When a new email arrives V3 · Subject Filter: [CREATE-EVENT])',
                    hint: `From: ${gmailReceiver} · Parse JSON sample payload (Content: Body → Create event V4 → Delete email V2):`,
                    body: CALENDAR_OUTBOUND_SCHEMA,
                  },
                ].map((tpl) => (
                  <div key={tpl.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#1E221F]">{tpl.label}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(tpl.body, tpl.label)}
                        className="inline-flex items-center gap-1 text-[#2D4A3E] hover:underline shrink-0"
                      >
                        <Copy className="w-3 h-3" /> Copy JSON
                      </button>
                    </div>
                    <p className="text-[11px] text-[#5E635C]">{tpl.hint}</p>
                    <pre className="p-2.5 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg text-[11px] font-mono text-[#1E221F] overflow-x-auto leading-relaxed">
                      {tpl.body}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Canvas LMS + ICS Fallback */}
        <section
          id="provider-card-canvas"
          className={`bg-[#FFFDF9] border rounded-xl p-6 space-y-4 transition-colors ${
            selectedNode === 'canvas'
              ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
              : 'border-[#E2DBD0]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-editorial text-xl font-medium">Canvas LMS</h2>
              <p className="text-xs text-[#5E635C]">
                Courses · Assignments · 72h Deadlines · .ics Schedule Import
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                feed?.health.canvas.connected ? 'text-[#2E6F40]' : 'text-[#5E635C]'
              }`}
            >
              {feed?.health.canvas.connected ? (
                <>
                  <CheckCircle2 className="w-4 h-4" /> API Connected
                </>
              ) : (
                'ICS Ready · API Optional'
              )}
            </span>
          </div>

          <p className="text-sm text-[#5E635C] leading-relaxed">
            For live course & assignment sync, set{' '}
            <code className="font-mono text-xs bg-[#EFEAE0] px-1 py-0.5 rounded">
              CANVAS_BASE_URL
            </code>{' '}
            and{' '}
            <code className="font-mono text-xs bg-[#EFEAE0] px-1 py-0.5 rounded">
              CANVAS_ACCESS_TOKEN
            </code>{' '}
            in Settings &gt; Secrets. Or upload a Canvas / Outlook{' '}
            <code className="font-mono text-xs bg-[#EFEAE0] px-1 py-0.5 rounded">.ics</code>{' '}
            calendar export right now for immediate schedule sync:
          </p>

          {feed?.health.canvas.error && (
            <p className="text-xs text-[#B03A3A]">{feed.health.canvas.error}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EFEAE0]">
            <span className="text-xs text-[#5E635C] tabular-nums-mono">
              {importedEvents.length} imported .ics events saved
            </span>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".ics,text/calendar"
                onChange={(e) => void handleIcsUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={icsImporting}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-lg transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {icsImporting ? 'Importing...' : 'Import .ics Calendar'}
              </button>
            </div>
          </div>
        </section>

        {/* Cloud Sync, Gemini & Preferences */}
        <section
          id="provider-card-cloud"
          className={`bg-[#FFFDF9] border rounded-xl p-6 space-y-5 transition-colors ${
            selectedNode === 'cloud'
              ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
              : 'border-[#E2DBD0]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-editorial text-xl font-medium">Account, Cloud Sync & Preferences</h2>
              <p className="text-xs text-[#5E635C]">
                {user.email} · Firebase Cloud Firestore · Gemini Studio
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2E6F40]">
              <CheckCircle2 className="w-4 h-4" /> Synced
            </span>
          </div>

          <div className="space-y-3 py-2 border-y border-[#EFEAE0]">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-[#1E221F]">Devanagari Micro-Labels</p>
                <p className="text-xs text-[#5E635C]">
                  Show quiet Sanskrit subtitles next to view headers (संकल्प, दृष्टि, अभ्यास)
                </p>
              </div>
              <input
                type="checkbox"
                checked={showDevanagari}
                onChange={(e) => void onToggleDevanagari(e.target.checked)}
                className="w-4 h-4 accent-[#2D4A3E]"
              />
            </label>

            <div className="flex items-center justify-between text-xs pt-1">
              <span className="text-[#5E635C]">Gemini Chat & Research Notebooks</span>
              <span className="font-medium text-[#2E6F40]">
                {feed?.health.gemini.connected ? 'Active (gemini-4-hydrogen)' : 'Server key required'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-[#5E635C]">Signed in as {user.displayName || user.email}</span>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#B03A3A] hover:bg-[#F6E9E4] rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
