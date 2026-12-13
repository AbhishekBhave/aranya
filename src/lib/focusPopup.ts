import { formatFocusTimer } from './focusTimer';

export interface FocusPopupSnapshot {
  phase: 'setup' | 'running' | 'reset';
  title: string;
  subtitle?: string;
  isPaused: boolean;
  secondsLeft: number;
  totalSeconds: number;
  resetSecondsLeft: number;
}

export interface FocusPopupCallbacks {
  onTogglePause: () => void;
  onCompleteNow: () => void;
  onFocusMainTab: () => void;
  onClosed: () => void;
}

export interface FocusPopupController {
  mode: 'document-pip' | 'video-pip' | 'window-popup';
  update: (snapshot: FocusPopupSnapshot) => void;
  close: () => void;
}

interface DocumentPictureInPictureApi {
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }) => Promise<Window>;
  window?: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

function buildInteractivePopupDocument(
  win: Window,
  initial: FocusPopupSnapshot,
  callbacks: FocusPopupCallbacks,
  mode: 'document-pip' | 'window-popup'
): FocusPopupController {
  const doc = win.document;
  doc.open();
  doc.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Ekagrata Focus · Aranya</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
      background: #F7F4EC;
      color: #1E221F;
      height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 14px 16px;
      user-select: none;
      overflow: hidden;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #A84B2F;
    }
    .bindu {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: #A84B2F;
      animation: breathe 3.4s ease-in-out infinite;
    }
    .bindu.paused {
      animation: none;
      opacity: 0.45;
    }
    .bindu.reset {
      background: #2E6F40;
    }
    @keyframes breathe {
      0%, 100% { transform: scale(0.92); opacity: 0.72; }
      50% { transform: scale(1.22); opacity: 1; }
    }
    .return-btn {
      border: 1px solid #E2DBD0;
      background: #FFFDF9;
      color: #5E635C;
      font-size: 11px;
      font-weight: 500;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .return-btn:hover {
      color: #1E221F;
      background: #EFEAE0;
    }
    .center {
      text-align: left;
      margin: 4px 0;
    }
    .timer {
      font-variant-numeric: tabular-nums;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 38px;
      line-height: 1.05;
      font-weight: 600;
      letter-spacing: -0.03em;
      color: #1E221F;
    }
    .subject {
      margin-top: 4px;
      font-size: 13px;
      font-weight: 500;
      color: #1E221F;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .subtitle {
      margin-top: 1px;
      font-size: 11px;
      color: #5E635C;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .progress-track {
      width: 100%;
      height: 4px;
      background: #E2DBD0;
      border-radius: 999px;
      overflow: hidden;
      margin: 6px 0 8px;
    }
    .progress-fill {
      height: 100%;
      background: #2D4A3E;
      border-radius: 999px;
      transition: width 0.35s linear;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .btn {
      flex: 1;
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid #E2DBD0;
      background: #FFFDF9;
      color: #1E221F;
      transition: background 0.15s;
    }
    .btn:hover { background: #EFEAE0; }
    .btn-primary {
      background: #2D4A3E;
      border-color: #2D4A3E;
      color: #FFFDF9;
    }
    .btn-primary:hover { background: #223A30; }
  </style>
</head>
<body>
  <div class="top">
    <div class="status-pill">
      <span id="bindu" class="bindu"></span>
      <span id="phase-label">EKAGRATA FOCUS</span>
    </div>
    <button id="return-btn" class="return-btn" type="button">Open Aranya ↗</button>
  </div>
  <div class="center">
    <div id="timer" class="timer">00:00</div>
    <div id="subject" class="subject"></div>
    <div id="subtitle" class="subtitle"></div>
  </div>
  <div>
    <div class="progress-track">
      <div id="progress" class="progress-fill" style="width: 0%"></div>
    </div>
    <div class="actions">
      <button id="pause-btn" class="btn" type="button">Pause</button>
      <button id="complete-btn" class="btn btn-primary" type="button">Complete</button>
    </div>
  </div>
</body>
</html>`);
  doc.close();

  const binduEl = doc.getElementById('bindu');
  const phaseLabelEl = doc.getElementById('phase-label');
  const timerEl = doc.getElementById('timer');
  const subjectEl = doc.getElementById('subject');
  const subtitleEl = doc.getElementById('subtitle');
  const progressEl = doc.getElementById('progress');
  const pauseBtn = doc.getElementById('pause-btn') as HTMLButtonElement | null;
  const completeBtn = doc.getElementById('complete-btn') as HTMLButtonElement | null;
  const returnBtn = doc.getElementById('return-btn') as HTMLButtonElement | null;

  pauseBtn?.addEventListener('click', () => callbacks.onTogglePause());
  completeBtn?.addEventListener('click', () => callbacks.onCompleteNow());
  returnBtn?.addEventListener('click', () => {
    window.focus();
    callbacks.onFocusMainTab();
  });

  let closedNotified = false;
  const notifyClosed = () => {
    if (closedNotified) return;
    closedNotified = true;
    callbacks.onClosed();
  };

  win.addEventListener('pagehide', notifyClosed);
  win.addEventListener('beforeunload', notifyClosed);

  const render = (snap: FocusPopupSnapshot) => {
    if (win.closed) {
      notifyClosed();
      return;
    }

    if (snap.phase === 'reset') {
      if (binduEl) binduEl.className = 'bindu reset';
      if (phaseLabelEl) phaseLabelEl.textContent = 'RESTORATIVE RESET';
      if (timerEl) timerEl.textContent = formatFocusTimer(snap.resetSecondsLeft);
      if (subjectEl) subjectEl.textContent = 'Step away from screens';
      if (subtitleEl) subtitleEl.textContent = snap.title;
      const pct = Math.max(0, Math.min(100, ((600 - snap.resetSecondsLeft) / 600) * 100));
      if (progressEl) {
        progressEl.style.width = `${pct.toFixed(1)}%`;
        progressEl.style.background = '#A84B2F';
      }
      if (pauseBtn) pauseBtn.style.display = 'none';
      if (completeBtn) completeBtn.textContent = 'Finish Break';
      return;
    }

    if (pauseBtn) pauseBtn.style.display = '';
    if (binduEl) binduEl.className = snap.isPaused ? 'bindu paused' : 'bindu';
    if (phaseLabelEl) {
      phaseLabelEl.textContent = snap.isPaused ? 'PAUSED · EKAGRATA' : 'EKAGRATA FOCUS';
    }
    if (timerEl) timerEl.textContent = formatFocusTimer(snap.secondsLeft);
    if (subjectEl) subjectEl.textContent = snap.title || 'Undivided Deep Work';
    if (subtitleEl) subtitleEl.textContent = snap.subtitle || '';

    const total = Math.max(1, snap.totalSeconds);
    const pct = Math.max(0, Math.min(100, ((total - snap.secondsLeft) / total) * 100));
    if (progressEl) {
      progressEl.style.width = `${pct.toFixed(1)}%`;
      progressEl.style.background = '#2D4A3E';
    }
    if (pauseBtn) pauseBtn.textContent = snap.isPaused ? 'Resume' : 'Pause';
    if (completeBtn) completeBtn.textContent = 'Complete';
  };

  render(initial);

  return {
    mode,
    update: render,
    close: () => {
      closedNotified = true;
      try {
        if (!win.closed) win.close();
      } catch {
        // Ignore cross-window close errors
      }
    },
  };
}

function drawCanvasTimerCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: FocusPopupSnapshot
) {
  ctx.fillStyle = '#F7F4EC';
  ctx.fillRect(0, 0, width, height);

  // Subtle card border
  ctx.strokeStyle = '#E2DBD0';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  const isReset = snap.phase === 'reset';

  // Bindu dot
  ctx.beginPath();
  ctx.arc(46, 54, 9, 0, Math.PI * 2);
  ctx.fillStyle = isReset ? '#2E6F40' : snap.isPaused ? '#C5BDB0' : '#A84B2F';
  ctx.fill();

  // Status label
  ctx.fillStyle = isReset ? '#2E6F40' : '#A84B2F';
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
  ctx.fillText(
    isReset ? 'RESTORATIVE RESET · ARANYA' : snap.isPaused ? 'PAUSED · EKAGRATA' : 'EKAGRATA FOCUS · ARANYA',
    68,
    61
  );

  // Main Countdown
  const timeText = formatFocusTimer(isReset ? snap.resetSecondsLeft : snap.secondsLeft);
  ctx.fillStyle = '#1E221F';
  ctx.font = '600 94px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText(timeText, 38, 178);

  // Subject title
  const rawTitle = isReset ? 'Step away for a restorative break' : snap.title || 'Undivided Deep Work';
  const truncatedTitle = rawTitle.length > 36 ? `${rawTitle.slice(0, 35)}…` : rawTitle;
  ctx.fillStyle = '#1E221F';
  ctx.font = '500 28px Georgia, "Times New Roman", serif';
  ctx.fillText(truncatedTitle, 38, 232);

  if (snap.subtitle) {
    const sub = snap.subtitle.length > 46 ? `${snap.subtitle.slice(0, 45)}…` : snap.subtitle;
    ctx.fillStyle = '#5E635C';
    ctx.font = '400 21px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
    ctx.fillText(sub, 38, 268);
  }

  // Progress Track
  const trackX = 38;
  const trackY = height - 48;
  const trackW = width - 76;
  const trackH = 10;

  ctx.fillStyle = '#E2DBD0';
  ctx.fillRect(trackX, trackY, trackW, trackH);

  const total = isReset ? 600 : Math.max(1, snap.totalSeconds);
  const left = isReset ? snap.resetSecondsLeft : snap.secondsLeft;
  const ratio = Math.max(0, Math.min(1, (total - left) / total));

  ctx.fillStyle = isReset ? '#A84B2F' : '#2D4A3E';
  ctx.fillRect(trackX, trackY, Math.round(trackW * ratio), trackH);
}

async function openVideoPictureInPicture(
  initial: FocusPopupSnapshot,
  callbacks: FocusPopupCallbacks
): Promise<FocusPopupController | null> {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 340;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') return null;

  drawCanvasTimerCard(ctx, canvas.width, canvas.height, initial);

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.style.position = 'fixed';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  video.style.bottom = '0';
  video.style.right = '0';

  const stream = canvas.captureStream(4);
  video.srcObject = stream;
  document.body.appendChild(video);

  const cleanupDom = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    video.srcObject = null;
    video.remove();
  };

  try {
    await video.play();
    const webkitVideo = video as HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
    };

    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
      await video.requestPictureInPicture();
    } else if (
      typeof webkitVideo.webkitSupportsPresentationMode === 'function' &&
      webkitVideo.webkitSupportsPresentationMode('picture-in-picture') &&
      typeof webkitVideo.webkitSetPresentationMode === 'function'
    ) {
      webkitVideo.webkitSetPresentationMode('picture-in-picture');
    } else {
      cleanupDom();
      return null;
    }
  } catch {
    cleanupDom();
    return null;
  }

  let closed = false;
  const handleLeave = () => {
    if (closed) return;
    closed = true;
    cleanupDom();
    callbacks.onClosed();
  };

  video.addEventListener('leavepictureinpicture', handleLeave);
  video.addEventListener('webkitpresentationmodechanged', () => {
    const mode = (video as unknown as { webkitPresentationMode?: string }).webkitPresentationMode;
    if (mode && mode !== 'picture-in-picture') {
      handleLeave();
    }
  });

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('pause', () => callbacks.onTogglePause());
      navigator.mediaSession.setActionHandler('play', () => callbacks.onTogglePause());
    } catch {
      // Ignore unsupported mediaSession handlers
    }
  }

  return {
    mode: 'video-pip',
    update: (snap) => {
      if (closed) return;
      drawCanvasTimerCard(ctx, canvas.width, canvas.height, snap);
    },
    close: () => {
      if (closed) return;
      closed = true;
      try {
        if (document.pictureInPictureElement === video) {
          void document.exitPictureInPicture().catch(() => {});
        }
      } catch {
        // Ignore PiP exit errors
      }
      cleanupDom();
    },
  };
}

/**
 * Opens an always-on-top floating focus timer visible across other browser tabs and apps.
 * Priority:
 *  1. Document Picture-in-Picture API (interactive always-on-top mini-window in Chrome/Edge/Arc/Brave)
 *  2. Canvas-streamed Video Picture-in-Picture (always-on-top OS PiP window in Safari & WebKit)
 *  3. Detached compact browser pop-up window fallback
 */
export async function openFloatingFocusPopup(
  initial: FocusPopupSnapshot,
  callbacks: FocusPopupCallbacks
): Promise<FocusPopupController> {
  // 1. Document Picture-in-Picture (Chromium)
  if (typeof window !== 'undefined' && window.documentPictureInPicture) {
    try {
      const pipWin = await window.documentPictureInPicture.requestWindow({
        width: 340,
        height: 206,
      });
      return buildInteractivePopupDocument(pipWin, initial, callbacks, 'document-pip');
    } catch {
      // Fall through to Video PiP or detached window
    }
  }

  // 2. Canvas -> Video Picture-in-Picture (Safari / macOS)
  const videoPip = await openVideoPictureInPicture(initial, callbacks);
  if (videoPip) {
    return videoPip;
  }

  // 3. Detached compact pop-up window fallback
  const popupWin = window.open(
    '',
    'aranya_ekagrata_timer',
    'popup=yes,width=344,height=216,menubar=no,toolbar=no,location=no,status=no,resizable=yes'
  );
  if (!popupWin) {
    throw new Error('Pop-up blocked by browser. Allow pop-ups for Aranya to float the timer.');
  }
  return buildInteractivePopupDocument(popupWin, initial, callbacks, 'window-popup');
}
