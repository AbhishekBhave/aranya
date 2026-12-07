import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Link2,
  RefreshCw,
  Sparkles,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { TACTILE_TAP } from '../MotionPrimitives';
import { BinduMark } from '../SacredMotifs';

export type ProviderNodeId = 'google' | 'microsoft' | 'canvas' | 'cloud';

interface SamyogaTopologyProps {
  showDevanagari: boolean;
  googleConnected: boolean;
  hasGoogleToken: boolean;
  isFetching: boolean;
  emailSyncRunning: boolean;
  icsImporting: boolean;
  canvasApiConnected: boolean;
  geminiConnected: boolean;
  outboundReady: boolean;
  selectedNode: ProviderNodeId | null;
  counts: {
    events: number;
    tasks: number;
    driveFiles: number;
    bridgeEvents: number;
    bridgeTasks: number;
    importedIcs: number;
  };
  onSelectNode: (id: ProviderNodeId) => void;
  onRefreshAll: () => void;
  onReconnectGoogle: () => void;
  onRunEmailSync: () => void;
  onDropIcsFile: (file: File) => void;
  onTriggerIcsPicker: () => void;
}

export function SamyogaTopology({
  showDevanagari,
  googleConnected,
  hasGoogleToken,
  isFetching,
  emailSyncRunning,
  icsImporting,
  canvasApiConnected,
  geminiConnected,
  outboundReady,
  selectedNode,
  counts,
  onSelectNode,
  onRefreshAll,
  onReconnectGoogle,
  onRunEmailSync,
  onDropIcsFile,
  onTriggerIcsPicker,
}: SamyogaTopologyProps) {
  const [icsDragOver, setIcsDragOver] = useState(false);

  const anyBusy = isFetching || emailSyncRunning || icsImporting;
  const canvasActive = canvasApiConnected || counts.importedIcs > 0;

  return (
    <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 md:p-6 space-y-4 shadow-[0_2px_12px_rgba(30,34,31,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-[#2D4A3E]">
          <Link2 className="w-3.5 h-3.5 text-[#A84B2F]" />
          <span>Samyoga Sync Rivers · Live Ecosystem Conduit</span>
          {showDevanagari && (
            <span className="font-devanagari text-[#5E635C] font-normal">· संयोग प्रवाह</span>
          )}
        </div>
        <span className="text-[11px] text-[#5E635C]">
          Click any orbital node to jump to its config · Drop a <code className="font-mono">.ics</code> file directly onto Canvas/ICS
        </span>
      </div>

      {/* Architectural Hub-and-Spoke Conduit Stage */}
      <div className="relative bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 md:p-6 overflow-hidden">
        {/* Background SVG Aqueduct Filaments (Desktop) */}
        <svg
          viewBox="0 0 800 280"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="hidden md:block absolute inset-0 w-full h-full pointer-events-none"
        >
          {/* Top-Left (Google Suite) -> Center Aranya */}
          <path
            d="M 190 68 C 300 68, 320 140, 400 140"
            fill="none"
            stroke={googleConnected ? '#2D4A3E' : '#C5BDB0'}
            strokeWidth={googleConnected ? '2.2' : '1.4'}
            strokeDasharray="6 5"
            className={
              googleConnected
                ? anyBusy
                  ? 'animate-sutra-flow-fast'
                  : 'animate-sutra-flow'
                : ''
            }
          />

          {/* Top-Right (M365 Bridge Inbound) -> Center Aranya */}
          <path
            d="M 610 62 C 500 62, 480 134, 400 134"
            fill="none"
            stroke={googleConnected ? '#2D4A3E' : '#C5BDB0'}
            strokeWidth={googleConnected ? '2' : '1.3'}
            strokeDasharray="6 5"
            className={
              googleConnected
                ? emailSyncRunning || isFetching
                  ? 'animate-sutra-flow-fast'
                  : 'animate-sutra-flow'
                : ''
            }
          />
          {/* Center Aranya -> Top-Right (M365 Outbound [CREATE-TODO]/[CREATE-EVENT]) */}
          <path
            d="M 400 146 C 480 146, 500 76, 610 76"
            fill="none"
            stroke={outboundReady ? '#A84B2F' : '#D5CEC2'}
            strokeWidth={outboundReady ? '1.8' : '1.1'}
            strokeDasharray="5 5"
            className={outboundReady ? 'animate-sutra-flow-reverse' : ''}
          />

          {/* Bottom-Left (Canvas / ICS) -> Center Aranya */}
          <path
            d="M 190 212 C 300 212, 320 140, 400 140"
            fill="none"
            stroke={canvasActive ? '#2D4A3E' : '#C5BDB0'}
            strokeWidth={canvasActive ? '2' : '1.3'}
            strokeDasharray="6 5"
            className={
              canvasActive
                ? icsImporting || isFetching
                  ? 'animate-sutra-flow-fast'
                  : 'animate-sutra-flow'
                : ''
            }
          />

          {/* Bottom-Right (Firestore & Gemini) <-> Center Aranya */}
          <path
            d="M 610 212 C 500 212, 480 140, 400 140"
            fill="none"
            stroke="#2E6F40"
            strokeWidth="2.2"
            strokeDasharray="6 5"
            className={anyBusy ? 'animate-sutra-flow-fast' : 'animate-sutra-flow'}
          />
        </svg>

        {/* Responsive 3-Column Orbital Grid */}
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          {/* Left Column Orbitals: Google Suite + Canvas/ICS */}
          <div className="space-y-4">
            {/* Orbital 1: Google Suite */}
            <div
              onClick={() => onSelectNode('google')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelectNode('google');
              }}
              className={`p-3.5 bg-[#FFFDF9] border rounded-xl space-y-2 cursor-pointer transition-colors ${
                selectedNode === 'google'
                  ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
                  : 'border-[#E2DBD0] hover:border-[#2D4A3E]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1E221F]">Google Suite</span>
                {googleConnected ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2E6F40]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Live
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C2851E]">
                    <AlertCircle className="w-3.5 h-3.5" /> {hasGoogleToken ? 'Syncing' : 'Token'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                Calendar · Tasks · {counts.driveFiles} Drive docs
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onReconnectGoogle();
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-md transition-colors"
                >
                  {googleConnected ? 'Refresh Token' : 'Connect Google'}
                </button>
              </div>
            </div>

            {/* Orbital 3: Canvas LMS + Interactive .ics Drop Target */}
            <div
              onClick={() => onSelectNode('canvas')}
              onDragOver={(e) => {
                e.preventDefault();
                if (!icsDragOver) setIcsDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIcsDragOver(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIcsDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) onDropIcsFile(file);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelectNode('canvas');
              }}
              className={`p-3.5 bg-[#FFFDF9] border rounded-xl space-y-2 cursor-pointer transition-colors ${
                icsDragOver
                  ? 'border-[#2D4A3E] bg-[#E5EFE9]/55 ring-2 ring-[#2D4A3E]/30'
                  : selectedNode === 'canvas'
                    ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
                    : 'border-[#E2DBD0] hover:border-[#2D4A3E]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1E221F]">Canvas &amp; .ics</span>
                <span
                  className={`text-[11px] font-medium ${
                    canvasActive ? 'text-[#2E6F40]' : 'text-[#5E635C]'
                  }`}
                >
                  {canvasApiConnected ? 'API Live' : `${counts.importedIcs} .ics saved`}
                </span>
              </div>
              <p className="text-[11px] text-[#5E635C]">
                {icsDragOver
                  ? 'Release .ics file to ingest calendar events!'
                  : 'Drop any .ics calendar file right onto this node'}
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  disabled={icsImporting}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTriggerIcsPicker();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-md transition-colors"
                >
                  <Upload className="w-3 h-3" />
                  {icsImporting ? 'Ingesting…' : 'Drop / Select .ics'}
                </button>
              </div>
            </div>
          </div>

          {/* Center Sanctuary Hub: Aranya Unified Core */}
          <div className="flex flex-col items-center justify-center py-3">
            <div className="relative flex flex-col items-center text-center bg-[#FFFDF9] border-2 border-[#2D4A3E]/35 rounded-2xl px-6 py-5 shadow-[0_8px_28px_rgba(30,34,31,0.06)] space-y-2.5 max-w-[230px] w-full">
              <div className="relative flex items-center justify-center">
                {anyBusy && (
                  <span className="absolute w-9 h-9 rounded-full bg-[#2D4A3E]/20 animate-ping" />
                )}
                <BinduMark size={24} className="text-[#A84B2F]" />
              </div>

              <div>
                <p className="font-editorial text-lg font-medium text-[#1E221F]">Aranya Core</p>
                <p className="text-[11px] tabular-nums-mono text-[#5E635C]">
                  {counts.events} events · {counts.tasks} tasks
                </p>
              </div>

              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                disabled={isFetching}
                onClick={onRefreshAll}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${isFetching ? 'animate-spin' : ''}`} />
                {isFetching ? 'Pulsing Sync…' : 'Pulse All Rivers'}
              </motion.button>
            </div>
          </div>

          {/* Right Column Orbitals: M365 Email Bridge + Cloud/Gemini */}
          <div className="space-y-4">
            {/* Orbital 2: M365 Email Sync Bridge */}
            <div
              onClick={() => onSelectNode('microsoft')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelectNode('microsoft');
              }}
              className={`p-3.5 bg-[#FFFDF9] border rounded-xl space-y-2 cursor-pointer transition-colors ${
                selectedNode === 'microsoft'
                  ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
                  : 'border-[#E2DBD0] hover:border-[#2D4A3E]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1E221F]">M365 Bridge</span>
                <span
                  className={`text-[11px] font-medium ${
                    outboundReady ? 'text-[#2E6F40]' : googleConnected ? 'text-[#2D4A3E]' : 'text-[#C2851E]'
                  }`}
                >
                  {outboundReady ? '2-Way Active' : googleConnected ? 'Inbound Active' : 'Idle'}
                </span>
              </div>
              <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                {counts.bridgeEvents} Outlook events · {counts.bridgeTasks} To-Dos
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  disabled={!googleConnected || emailSyncRunning}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRunEmailSync();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-md transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${emailSyncRunning ? 'animate-spin' : ''}`} />
                  {emailSyncRunning ? 'Scanning…' : 'Scan [OUTLOOK-SYNC]'}
                </button>
              </div>
            </div>

            {/* Orbital 4: Cloud Sync & Gemini */}
            <div
              onClick={() => onSelectNode('cloud')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelectNode('cloud');
              }}
              className={`p-3.5 bg-[#FFFDF9] border rounded-xl space-y-2 cursor-pointer transition-colors ${
                selectedNode === 'cloud'
                  ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
                  : 'border-[#E2DBD0] hover:border-[#2D4A3E]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1E221F]">Cloud &amp; Gemini</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2E6F40]">
                  <Sparkles className="w-3 h-3" /> Synced
                </span>
              </div>
              <p className="text-[11px] text-[#5E635C]">
                Firestore real-time · {geminiConnected ? 'Gemini Studio active' : 'Gemini server key'}
              </p>
              <div className="pt-1">
                <span className="inline-block px-2 py-0.5 text-[10px] font-medium bg-[#E5EFE9] text-[#223A30] rounded">
                  Encrypted per-user vault
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
