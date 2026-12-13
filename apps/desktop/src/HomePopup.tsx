import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";
import { formatHotkeyLabel } from "./settings";
import { attachCrossMonitorDrag, minimizeAppWindow } from "./windowDrag";

export type CaptureMode = "rectangle" | "fullscreen";

type Props = {
  hotkey: string;
  capturing?: boolean;
  onCapture: (mode: CaptureMode) => void;
  onSettings: () => void;
};

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function closeWindow() {
  if (!isTauri()) {
    window.close();
    return;
  }
  try {
    await getCurrentWindow().hide();
  } catch {
    /* ignore */
  }
}

export function HomePopup({
  hotkey,
  capturing = false,
  onCapture,
  onSettings,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    return attachCrossMonitorDrag(el);
  }, []);

  return (
    <div className="fs-shell" ref={rootRef}>
      <div className="fs-toolbar">
        <div className="fs-drag-grip" title="Drag to move across displays" aria-hidden>
          <span />
          <span />
        </div>

        <div className="fs-brand-compact" title="frostSnip - drag to move">
          <Mark />
          <span>
            frost<span className="fs-brand-snip">Snip</span>
          </span>
        </div>

        <div className="fs-sep" />

        <div className="fs-mode-row" role="group" aria-label="Capture options">
          <button
            type="button"
            className="fs-primary"
            onClick={() => onCapture("rectangle")}
            disabled={capturing}
            title="Drag a rectangle on your screen"
          >
            <RectIcon />
            {capturing ? "Capturing…" : "Rectangle"}
          </button>

          <button
            type="button"
            className="fs-tool fs-mode-btn"
            onClick={() => onCapture("fullscreen")}
            disabled={capturing}
            title="Capture the full screen"
          >
            <FullIcon />
            {capturing ? "Capturing…" : "Full screen"}
          </button>
        </div>

        <div className="fs-flex" title="Drag to move across displays" />

        <kbd className="fs-hotkey" title="Screenshot shortcut (rectangle)">
          {formatHotkeyLabel(hotkey)}
        </kbd>

        <button
          type="button"
          className="fs-icon-btn"
          aria-label="Settings"
          title="Settings"
          onClick={onSettings}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <path
              d="M19.4 13a7.8 7.8 0 0 0 .1-2l2-1.5-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.5a7.8 7.8 0 0 0 0 2l-2 1.5 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1L11 21h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4-2-1.5Z"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        <button
          type="button"
          className="fs-icon-btn"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => void minimizeAppWindow()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
            <path d="M2 6.5h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>

        <button
          type="button"
          className="fs-icon-btn fs-close"
          aria-label="Close"
          onClick={() => void closeWindow()}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
            <path d="M2 2l8 8M10 2 2 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function Mark() {
  return (
    <svg className="fs-mark" width="22" height="22" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="6" fill="#00786f" />
      <path
        d="M9 11V8h3M20 8h3v3M23 21v3h-3M12 24H9v-3"
        stroke="#fff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <rect x="10" y="14" width="12" height="4" rx="2" fill="#fff" fillOpacity="0.92" />
    </svg>
  );
}

function RectIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="4" y="6" width="16" height="12" rx="1.5" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function FullIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
