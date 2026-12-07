import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { TaskItem } from '../../types/aranya';
import { ARANYA_CANOPY_SPRING, ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { BinduMark, BodhiBudGlyph, PeepalLeafGlyph } from '../SacredMotifs';

const SESSION_HOME_KEY = 'aranya_canopy_home_parted_v1';
const SESSION_SIGNIN_KEY = 'aranya_canopy_signin_parted_v1';

function LeftPeepalBoughSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 880 1000"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="peepal-lamina-main" x1="0%" y1="10%" x2="95%" y2="85%">
          <stop offset="0%" stopColor="#1B2F26" />
          <stop offset="52%" stopColor="#264336" />
          <stop offset="100%" stopColor="#2F5343" />
        </linearGradient>
        <linearGradient id="peepal-lamina-under" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#14231C" />
          <stop offset="100%" stopColor="#21392E" />
        </linearGradient>
        <linearGradient id="peepal-vein-gold" x1="0%" y1="20%" x2="100%" y2="75%">
          <stop offset="0%" stopColor="#EFEAE0" stopOpacity="0.55" />
          <stop offset="65%" stopColor="#D8C8A8" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#C2851E" stopOpacity="0.65" />
        </linearGradient>
      </defs>

      {/* Deep canopy background shadow frond */}
      <path
        d="M-120 -60 C 180 -40, 520 60, 740 310 C 600 560, 340 860, -120 1040 Z"
        fill="url(#peepal-lamina-under)"
        opacity="0.92"
      />

      {/* Primary Sacred Peepal Leaf sweeping across center */}
      <path
        d="M-80 120
           C 80 -30, 390 -20, 585 165
           C 705 280, 775 410, 862 495
           C 760 545, 675 645, 545 765
           C 355 940, 95 975, -80 860 Z"
        fill="url(#peepal-lamina-main)"
        stroke="#E5DEC9"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />

      {/* Secondary upper-left companion Peepal frond */}
      <path
        d="M-60 -40
           C 140 -50, 340 25, 455 160
           C 515 230, 555 295, 610 335
           C 535 365, 460 415, 360 480
           C 205 580, 30 580, -60 490 Z"
        fill="#1E352B"
        stroke="#EFEAE0"
        strokeOpacity="0.16"
        strokeWidth="1.2"
      />

      {/* Primary sunlit midrib */}
      <path
        d="M-60 498 C 210 492, 535 490, 854 495"
        stroke="url(#peepal-vein-gold)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Arcuate lateral Peepal venation */}
      <g stroke="#EFEAE0" strokeOpacity="0.26" strokeWidth="1.35" strokeLinecap="round">
        <path d="M110 496 C 175 360, 275 235, 415 155" />
        <path d="M245 494 C 310 375, 405 275, 535 205" />
        <path d="M385 493 C 445 395, 525 320, 640 272" />
        <path d="M525 493 C 575 425, 640 375, 725 352" />
        <path d="M650 494 C 688 455, 730 432, 782 422" />

        <path d="M110 496 C 175 635, 275 755, 415 832" />
        <path d="M245 496 C 310 618, 405 715, 535 782" />
        <path d="M385 495 C 445 595, 525 668, 640 715" />
        <path d="M525 495 C 575 562, 640 612, 725 635" />
        <path d="M650 495 C 688 535, 730 558, 782 568" />
      </g>

      {/* Delicate sunlit dew nodes along veins */}
      <circle cx="415" cy="155" r="3" fill="#C2851E" opacity="0.55" />
      <circle cx="535" cy="205" r="2.5" fill="#EFEAE0" opacity="0.45" />
      <circle cx="640" cy="715" r="2.8" fill="#C2851E" opacity="0.45" />
    </svg>
  );
}

function RightBanyanBoughSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 880 1000"
      preserveAspectRatio="xMinYMid slice"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="banyan-lamina-main" x1="100%" y1="15%" x2="5%" y2="85%">
          <stop offset="0%" stopColor="#1A2E25" />
          <stop offset="55%" stopColor="#254135" />
          <stop offset="100%" stopColor="#2D4E3F" />
        </linearGradient>
        <linearGradient id="banyan-lamina-under" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#13221B" />
          <stop offset="100%" stopColor="#1F372C" />
        </linearGradient>
        <linearGradient id="banyan-vein-warm" x1="100%" y1="30%" x2="0%" y2="65%">
          <stop offset="0%" stopColor="#EFEAE0" stopOpacity="0.52" />
          <stop offset="65%" stopColor="#DFC7B0" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#A84B2F" stopOpacity="0.62" />
        </linearGradient>
      </defs>

      {/* Deep under-canopy Banyan silhouette */}
      <path
        d="M1000 -50 C 680 -20, 350 90, 135 350 C 275 610, 540 880, 1000 1050 Z"
        fill="url(#banyan-lamina-under)"
        opacity="0.93"
      />

      {/* Broad Sacred Banyan Leaf overlapping center */}
      <path
        d="M960 110
           C 760 -35, 445 -10, 245 185
           C 125 302, 58 415, 22 505
           C 72 585, 155 690, 295 800
           C 495 955, 775 975, 960 855 Z"
        fill="url(#banyan-lamina-main)"
        stroke="#E5DEC9"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />

      {/* Lower-right companion Banyan leaf */}
      <path
        d="M950 480
           C 780 420, 575 450, 435 565
           C 360 625, 315 688, 270 735
           C 345 775, 435 835, 555 895
           C 715 975, 865 965, 950 890 Z"
        fill="#1D3329"
        stroke="#EFEAE0"
        strokeOpacity="0.16"
        strokeWidth="1.2"
      />

      {/* Banyan primary midrib */}
      <path
        d="M940 502 C 660 506, 335 508, 28 505"
        stroke="url(#banyan-vein-warm)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Sweeping lateral Banyan ribs */}
      <g stroke="#EFEAE0" strokeOpacity="0.25" strokeWidth="1.35" strokeLinecap="round">
        <path d="M760 503 C 695 362, 590 240, 445 162" />
        <path d="M620 504 C 555 380, 455 278, 325 212" />
        <path d="M475 505 C 415 405, 332 328, 218 282" />
        <path d="M335 505 C 285 435, 222 385, 138 362" />
        <path d="M210 505 C 172 465, 132 442, 82 432" />

        <path d="M760 503 C 695 642, 590 760, 445 838" />
        <path d="M620 505 C 555 625, 455 722, 325 788" />
        <path d="M475 506 C 415 602, 332 678, 218 725" />
        <path d="M335 506 C 285 572, 222 622, 138 645" />
        <path d="M210 506 C 172 545, 132 568, 82 578" />
      </g>

      <circle cx="445" cy="162" r="2.8" fill="#EFEAE0" opacity="0.45" />
      <circle cx="325" cy="788" r="3" fill="#A84B2F" opacity="0.55" />
    </svg>
  );
}

interface CanopyEntranceOverlayProps {
  variant: 'home' | 'signin';
  reflectionTitle?: string;
  reflectionLabel?: string;
  sankalpaDoneCount?: number;
  sankalpaTotalCount?: number;
  forceReplayCounter?: number;
}

export function CanopyEntranceOverlay({
  variant,
  reflectionTitle,
  reflectionLabel,
  sankalpaDoneCount = 0,
  sankalpaTotalCount = 0,
  forceReplayCounter = 0,
}: CanopyEntranceOverlayProps) {
  const storageKey = variant === 'home' ? SESSION_HOME_KEY : SESSION_SIGNIN_KEY;

  const [phase, setPhase] = useState<'clasped' | 'parting' | 'hidden'>(() => {
    if (typeof window === 'undefined') return 'hidden';
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return 'hidden';
    }
    try {
      return window.sessionStorage.getItem(storageKey) === '1' ? 'hidden' : 'clasped';
    } catch {
      return 'clasped';
    }
  });

  const triggerPart = useCallback(() => {
    setPhase((prev) => {
      if (prev !== 'clasped') return prev;
      try {
        window.sessionStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage errors in private modes
      }
      return 'parting';
    });
  }, [storageKey]);

  // Support manual replay from TodayView
  useEffect(() => {
    if (forceReplayCounter > 0) {
      setPhase('clasped');
    }
  }, [forceReplayCounter]);

  // Auto-part gently after a brief contemplative beat, or immediately on user scroll/key/click
  useEffect(() => {
    if (phase !== 'clasped') return;

    const autoTimer = window.setTimeout(() => {
      triggerPart();
    }, 820);

    const onImmediateInteract = () => triggerPart();
    window.addEventListener('wheel', onImmediateInteract, { passive: true });
    window.addEventListener('touchmove', onImmediateInteract, { passive: true });
    window.addEventListener('keydown', onImmediateInteract);

    return () => {
      window.clearTimeout(autoTimer);
      window.removeEventListener('wheel', onImmediateInteract);
      window.removeEventListener('touchmove', onImmediateInteract);
      window.removeEventListener('keydown', onImmediateInteract);
    };
  }, [phase, triggerPart]);

  // Unmount overlay once leaves finish sweeping off-screen
  useEffect(() => {
    if (phase !== 'parting') return;
    const hideTimer = window.setTimeout(() => {
      setPhase('hidden');
    }, 1050);
    return () => window.clearTimeout(hideTimer);
  }, [phase]);

  if (phase === 'hidden') return null;

  const isClasped = phase === 'clasped';

  return (
    <div
      onClick={triggerPart}
      role="presentation"
      className={`fixed inset-0 z-50 overflow-hidden select-none ${
        isClasped ? 'cursor-pointer pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Warm dappled morning sunlight veil that clears as leaves part */}
      <motion.div
        initial={{ opacity: 0.92 }}
        animate={{ opacity: isClasped ? 0.96 : 0 }}
        transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-0 bg-[radial-gradient(circle_at_center,#F7F4EC_0%,#223A30_75%)]"
      />

      {/* Left Sacred Peepal Bough */}
      <motion.div
        initial={{ x: '0%', y: '0%', rotate: 0, scale: 1 }}
        animate={
          isClasped
            ? { x: '0%', y: '0%', rotate: 0, scale: 1 }
            : { x: '-106%', y: '-3%', rotate: -8.5, scale: 1.05 }
        }
        transition={ARANYA_CANOPY_SPRING}
        style={{ willChange: 'transform', transformOrigin: 'left center' }}
        className="absolute inset-y-[-6%] left-[-4%] w-[68vw] md:w-[62vw] drop-shadow-[16px_0_36px_rgba(18,30,24,0.45)]"
      >
        <LeftPeepalBoughSvg className="w-full h-full" />
      </motion.div>

      {/* Right Sacred Banyan Bough */}
      <motion.div
        initial={{ x: '0%', y: '0%', rotate: 0, scale: 1 }}
        animate={
          isClasped
            ? { x: '0%', y: '0%', rotate: 0, scale: 1 }
            : { x: '106%', y: '3%', rotate: 8.5, scale: 1.05 }
        }
        transition={ARANYA_CANOPY_SPRING}
        style={{ willChange: 'transform', transformOrigin: 'right center' }}
        className="absolute inset-y-[-6%] right-[-4%] w-[68vw] md:w-[62vw] drop-shadow-[-16px_0_36px_rgba(18,30,24,0.45)]"
      >
        <RightBanyanBoughSvg className="w-full h-full" />
      </motion.div>

      {/* Center Seed Seal on the Seam */}
      <AnimatePresence>
        {isClasped && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.08, filter: 'blur(6px)' }}
            transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 flex items-center justify-center p-6"
          >
            <div className="max-w-sm w-full bg-[#FFFDF9]/95 backdrop-blur-xs border border-[#E2DBD0] rounded-2xl px-6 py-5 text-center shadow-[0_20px_50px_rgba(15,28,22,0.38)] space-y-2.5">
              <div className="flex items-center justify-center gap-2 text-xs text-[#A84B2F]">
                <BinduMark size={16} className="text-[#A84B2F]" />
                <span className="font-devanagari tracking-wide">
                  {reflectionLabel || 'अरण्य · प्रवेश'}
                </span>
              </div>
              <p className="font-editorial text-xl font-medium text-[#1E221F] leading-snug">
                {reflectionTitle || 'Entering the Quiet Forest Sanctuary'}
              </p>
              {variant === 'home' && (
                <p className="text-xs text-[#5E635C] tabular-nums-mono">
                  {sankalpaTotalCount > 0
                    ? `${sankalpaDoneCount} / ${sankalpaTotalCount} Sankalpas complete · Parting canopy...`
                    : 'Three calm resolves · Parting canopy...'}
                </p>
              )}
              {variant === 'signin' && (
                <p className="text-xs text-[#5E635C]">
                  Deep work, study &amp; reflection · Click anywhere to enter
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface TodayCanopySanctuaryBarProps {
  sankalpaTasks: TaskItem[];
  veilActive: boolean;
  showDevanagari: boolean;
  onToggleVeil: () => void;
  onReplayEntrance: () => void;
  onFocusSankalpa: (task: TaskItem) => void;
  onScrollToTasks: () => void;
}

export function TodayCanopySanctuaryBar({
  sankalpaTasks,
  veilActive,
  showDevanagari,
  onToggleVeil,
  onReplayEntrance,
  onFocusSankalpa,
  onScrollToTasks,
}: TodayCanopySanctuaryBarProps) {
  return (
    <>
      {/* Ambient Peripheral Canopy Fronds when Sanctuary Veil (Overwhelm Shutter) is drawn */}
      <AnimatePresence>
        {veilActive && (
          <>
            <motion.div
              initial={{ x: '-100%', opacity: 0 }}
              animate={{ x: '-42%', opacity: 0.92 }}
              exit={{ x: '-100%', opacity: 0 }}
              transition={ARANYA_CANOPY_SPRING}
              className="hidden xl:block fixed inset-y-0 left-0 w-[24vw] z-30 pointer-events-none drop-shadow-[8px_0_24px_rgba(20,34,27,0.18)]"
              aria-hidden="true"
            >
              <LeftPeepalBoughSvg className="w-full h-full" />
            </motion.div>
            <motion.div
              initial={{ x: '100%', opacity: 0 }}
              animate={{ x: '42%', opacity: 0.92 }}
              exit={{ x: '100%', opacity: 0 }}
              transition={ARANYA_CANOPY_SPRING}
              className="hidden xl:block fixed inset-y-0 right-0 w-[24vw] z-30 pointer-events-none drop-shadow-[-8px_0_24px_rgba(20,34,27,0.18)]"
              aria-hidden="true"
            >
              <RightBanyanBoughSvg className="w-full h-full" />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Docked Canopy Arch Instrument on TodayView */}
      <div className="relative overflow-hidden bg-gradient-to-r from-[#EFEAE0]/90 via-[#FFFDF9] to-[#EFEAE0]/90 border border-[#E2DBD0] rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 shadow-[0_2px_10px_rgba(30,34,31,0.03)]">
        {/* Subtle Corner Botanical Silhouettes */}
        <svg
          viewBox="0 0 140 80"
          fill="none"
          aria-hidden="true"
          className="absolute -left-2 -top-2 w-28 h-16 text-[#2D4A3E]/12 pointer-events-none"
        >
          <path
            d="M0 0 C 55 4, 95 24, 126 58 C 80 62, 35 48, 0 28 Z"
            fill="currentColor"
          />
          <path d="M0 10 C 45 22, 85 38, 122 57" stroke="#2D4A3E" strokeOpacity="0.22" />
        </svg>
        <svg
          viewBox="0 0 140 80"
          fill="none"
          aria-hidden="true"
          className="absolute -right-2 -top-2 w-28 h-16 text-[#2D4A3E]/12 pointer-events-none scale-x-[-1]"
        >
          <path
            d="M0 0 C 55 4, 95 24, 126 58 C 80 62, 35 48, 0 28 Z"
            fill="currentColor"
          />
          <path d="M0 10 C 45 22, 85 38, 122 57" stroke="#2D4A3E" strokeOpacity="0.22" />
        </svg>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Left: Canopy Identity + 3 Interactive Sankalpa Stem Buds */}
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 pr-2 border-r border-[#E2DBD0]">
              <PeepalLeafGlyph size={18} filled className="text-[#2D4A3E] shrink-0" />
              <div className="leading-tight">
                <p className="text-xs font-semibold text-[#1E221F]">
                  Canopy Threshold
                  {showDevanagari && (
                    <span className="font-devanagari font-normal text-[#A84B2F] ml-1.5">
                      · अरण्य छाया
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-[#5E635C]">
                  {veilActive
                    ? 'Sanctuary Veil active · Queue & inbox tucked away'
                    : 'Click a Sankalpa bud to launch Ekagrata focus'}
                </p>
              </div>
            </div>

            {/* 3 Living Sankalpa Stem Buds */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sankalpa Canopy Buds">
              {[0, 1, 2].map((slotIdx) => {
                const task = sankalpaTasks[slotIdx];
                const state: 'dormant' | 'bud' | 'bloom' = !task
                  ? 'dormant'
                  : task.status === 'done'
                    ? 'bloom'
                    : 'bud';

                return (
                  <motion.button
                    key={task?.id || `slot-${slotIdx}`}
                    type="button"
                    whileTap={TACTILE_TAP}
                    transition={ARANYA_SPRING}
                    onClick={() => {
                      if (task && task.status !== 'done') {
                        onFocusSankalpa(task);
                      } else if (!task) {
                        onScrollToTasks();
                      }
                    }}
                    title={
                      !task
                        ? `Slot 0${slotIdx + 1} open — click to pin a task from your queue`
                        : task.status === 'done'
                          ? `Completed: ${task.title}`
                          : `Launch 90m Ekagrata Focus for "${task.title}"`
                    }
                    className={`min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-colors max-w-[210px] ${
                      state === 'bloom'
                        ? 'bg-[#E5EFE9] border-[#2E6F40]/35 text-[#223A30]'
                        : state === 'bud'
                          ? 'bg-[#FFFDF9] border-[#A84B2F]/40 text-[#1E221F] hover:bg-[#F6E9E4]/65'
                          : 'bg-[#F7F4EC]/80 border-dashed border-[#D6CEC1] text-[#5E635C] hover:border-[#2D4A3E]'
                    }`}
                  >
                    <BodhiBudGlyph
                      state={state}
                      size={16}
                      className={
                        state === 'bloom'
                          ? 'text-[#2E6F40] shrink-0'
                          : state === 'bud'
                            ? 'text-[#A84B2F] shrink-0'
                            : 'text-[#5E635C] shrink-0'
                      }
                    />
                    <span className="truncate font-medium">
                      {task ? task.title : `0${slotIdx + 1} · Seed Slot`}
                    </span>
                    {state === 'bud' && (
                      <Play className="w-3 h-3 text-[#A84B2F] shrink-0 opacity-75" />
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Right: Draw Canopy (Sanctuary Veil) & Replay Controls */}
          <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={onReplayEntrance}
              title="Part canopy leaves again"
              aria-label="Replay parting canopy leaves"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 text-xs text-[#5E635C] hover:text-[#2D4A3E] bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E]/50 rounded-xl transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={onToggleVeil}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap ${
                veilActive
                  ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                  : 'bg-[#FFFDF9] text-[#2D4A3E] border-[#E2DBD0] hover:bg-[#E5EFE9]/70 hover:border-[#2D4A3E]/40'
              }`}
            >
              {veilActive ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  Part Canopy (Full View)
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  Draw Canopy Veil
                </>
              )}
            </motion.button>
          </div>
        </div>
      </div>

      {/* Calm Sanctuary Veil Notice when lower queue/triage is tucked behind the leaves */}
      <AnimatePresence>
        {veilActive && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={ARANYA_SPRING}
            className="flex items-center justify-between gap-3 px-4 py-3 bg-[#E5EFE9]/70 border border-[#2D4A3E]/25 rounded-xl text-xs text-[#223A30]"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[#2D4A3E] shrink-0" />
              <span>
                <strong>Sanctuary Veil is drawn:</strong> Task queues and external triage are tucked behind the canopy so you can center on your three Sankalpas.
              </span>
            </span>
            <button
              type="button"
              onClick={onToggleVeil}
              className="font-semibold underline hover:text-[#1E221F] whitespace-nowrap"
            >
              Reveal Cockpit
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
