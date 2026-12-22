import { ANNOTATION_COLORS, type AnnotationTool } from "@snapshort/core";
import { prewarmOcr, recognizeWords } from "@snapshort/ocr";
import { useCallback, useEffect, useRef, useState } from "react";
import { copyPngToClipboard, downloadPng, exportStagePng } from "./export";
import { magnifierPlacement, ZOOM_SIZES } from "./magnifier";
import { detectPiiFromOcr, useEditorStore } from "./store";

const TOOLS: Array<{ id: AnnotationTool; label: string; tip: string }> = [
  { id: "select", label: "Select", tip: "V" },
  { id: "arrow", label: "Arrow", tip: "A" },
  { id: "pen", label: "Pen", tip: "P" },
  { id: "rect", label: "Rect", tip: "R" },
  { id: "underline", label: "Line", tip: "U" },
  { id: "text", label: "Text", tip: "T" },
  { id: "frost", label: "Pixelate", tip: "B" },
  { id: "zoom", label: "Zoom", tip: "Z" },
];

export interface EditorToolbarProps {
  onClose?: () => void;
  mode?: "full" | "lite";
  /** Desktop Save dialog - when set, used instead of browser download. Resolve false if the user cancelled. */
  onSaveFile?: (dataUrl: string, filename: string) => Promise<boolean | void>;
  onMinimize?: () => void;
  onNewScreenshot?: () => void;
  /** Also copy the image to the clipboard after a successful save */
  copyOnSave?: boolean;
}

const DISCARD_PROMPT = "Discard your edits and close this screenshot?";

export function EditorToolbar({
  onClose,
  mode = "full",
  onSaveFile,
  onNewScreenshot,
  copyOnSave = false,
}: EditorToolbarProps) {
  const [actionNote, setActionNote] = useState<{ text: string; error: boolean } | null>(null);
  const noteTimer = useRef<number | undefined>(undefined);
  const flash = useCallback((text: string, error = false) => {
    window.clearTimeout(noteTimer.current);
    setActionNote({ text, error });
    noteTimer.current = window.setTimeout(() => setActionNote(null), 2500);
  }, []);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);

  const tool = useEditorStore((s) => s.tool);
  const color = useEditorStore((s) => s.color);
  const strokeWidth = useEditorStore((s) => s.strokeWidth);
  const scanning = useEditorStore((s) => s.scanning);
  const locateNote = useEditorStore((s) => s.locateNote);
  const piiHits = useEditorStore((s) => s.piiHits);
  const imageDataUrl = useEditorStore((s) => s.imageDataUrl);
  const width = useEditorStore((s) => s.width);
  const height = useEditorStore((s) => s.height);
  const annotations = useEditorStore((s) => s.annotations);
  const setTool = useEditorStore((s) => s.setTool);
  const setColor = useEditorStore((s) => s.setColor);
  const setStrokeWidth = useEditorStore((s) => s.setStrokeWidth);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const removeSelected = useEditorStore((s) => s.removeSelected);
  const setScanning = useEditorStore((s) => s.setScanning);
  const setPiiHits = useEditorStore((s) => s.setPiiHits);
  const setLocateNote = useEditorStore((s) => s.setLocateNote);
  const applyAllPii = useEditorStore((s) => s.applyAllPii);
  const zoomScale = useEditorStore((s) => s.zoomScale);
  const setZoomScale = useEditorStore((s) => s.setZoomScale);
  const selectedId = useEditorStore((s) => s.selectedId);
  const updateAnnotation = useEditorStore((s) => s.updateAnnotation);

  useEffect(() => {
    void prewarmOcr();
  }, []);

  const exportImage = useCallback(async () => {
    if (!imageDataUrl || !width || !height) return null;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image load failed"));
      img.src = imageDataUrl;
    });
    return exportStagePng(img, annotations, width, height);
  }, [imageDataUrl, width, height, annotations]);

  const onCopy = useCallback(async () => {
    try {
      const url = await exportImage();
      if (!url) return;
      await copyPngToClipboard(url);
      flash("Copied");
    } catch (err) {
      console.error("[frostsnip] copy failed", err);
      flash("Copy failed", true);
    }
  }, [exportImage, flash]);

  const onSave = useCallback(async () => {
    let url: string | null = null;
    try {
      url = await exportImage();
      if (!url) return;
      const filename = `frostSnip-${Date.now()}.png`;
      if (onSaveFile) {
        if ((await onSaveFile(url, filename)) === false) return;
      } else {
        downloadPng(url, filename);
      }
    } catch (err) {
      console.error("[frostsnip] save failed", err);
      window.alert(`Could not save image.\n\n${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!copyOnSave) {
      flash("Saved");
      return;
    }
    try {
      await copyPngToClipboard(url);
      flash("Saved and copied");
    } catch (err) {
      console.error("[frostsnip] copy after save failed", err);
      flash("Saved, but copy failed", true);
    }
  }, [exportImage, onSaveFile, copyOnSave, flash]);

  const runLocate = useCallback(async () => {
    if (!imageDataUrl) return;
    const source = imageDataUrl;
    const stillCurrent = () => useEditorStore.getState().imageDataUrl === source;
    setTool("locate");
    setScanning(true);
    setLocateNote("");
    try {
      const words = await recognizeWords(source);
      if (!stillCurrent()) return;
      const hits = detectPiiFromOcr(words);
      if (hits.length === 0) {
        setPiiHits([]);
        setLocateNote(words.length === 0 ? "No text found" : "No PII found");
      } else {
        setPiiHits(hits);
        setLocateNote(`Found ${hits.length} item${hits.length === 1 ? "" : "s"}`);
      }
    } catch (err) {
      console.error(err);
      if (!stillCurrent()) return;
      setPiiHits([]);
      setLocateNote(err instanceof Error ? err.message : "Locate PII failed");
    } finally {
      if (stillCurrent()) setScanning(false);
    }
  }, [imageDataUrl, setTool, setScanning, setPiiHits, setLocateNote]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();

      if (mod) {
        if (k === "z" && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          undo();
          return;
        }
        if ((k === "z" && e.shiftKey) || k === "y") {
          e.preventDefault();
          e.stopPropagation();
          redo();
          return;
        }
        if (k === "c" && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          void onCopy();
          return;
        }
        if (k === "s" && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          void onSave();
          return;
        }
        if (k === "a" && mode === "full") {
          e.preventDefault();
          return;
        }
        return;
      }

      if (e.key === "Escape") {
        const state = useEditorStore.getState();
        if (state.selectedId) {
          e.preventDefault();
          state.select(null);
          return;
        }
        if (onClose) {
          e.preventDefault();
          if (state.annotations.length === 0 || window.confirm(DISCARD_PROMPT)) onClose();
        }
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
        return;
      }

      if (mode !== "full") return;

      const map: Record<string, AnnotationTool> = {
        v: "select",
        a: "arrow",
        p: "pen",
        r: "rect",
        u: "underline",
        t: "text",
        b: "frost",
        z: "zoom",
        l: "locate",
      };
      if (map[k]) {
        e.preventDefault();
        if (map[k] === "locate") void runLocate();
        else setTool(map[k]!);
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [setTool, undo, redo, removeSelected, mode, onCopy, onSave, onClose, runLocate]);

  const tools =
    mode === "lite"
      ? TOOLS.filter((t) => t.id === "select" || t.id === "frost")
      : TOOLS;

  return (
    <header className="ss-toolbar" role="toolbar">
      <div className="ss-brand">
        <span className="ss-brand-mark" aria-hidden>
          f
        </span>
        <span className="ss-brand-name">
          frost<span>Snip</span>
          {mode === "lite" ? " Lite" : ""}
        </span>
      </div>

      <nav className="ss-tool-group" aria-label="Tools">
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`ss-tool${tool === t.id ? " is-active" : ""}`}
            title={`${t.label} (${t.tip})`}
            onClick={() => setTool(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {mode === "full" && (
        <label className="ss-zoom-size">
          <span>Zoom size</span>
          <select
            aria-label="Zoom size"
            value={zoomScale}
            onChange={(e) => {
              const next = Number(e.target.value);
              setZoomScale(next);
              const selected = annotations.find((a) => a.id === selectedId);
              if (!selected || selected.tool !== "zoom") return;
              const place = magnifierPlacement(
                selected.x,
                selected.y,
                selected.width,
                selected.height,
                width,
                height,
                next,
              );
              updateAnnotation(selected.id, { ...place, scale: next });
            }}
          >
            {ZOOM_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}×
              </option>
            ))}
          </select>
        </label>
      )}

      {mode === "full" && (
        <div className="ss-tool-group ss-colors" aria-label="Style">
          {ANNOTATION_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`ss-swatch${color === c ? " is-active" : ""}`}
              style={{ background: c }}
              aria-label={c}
              onClick={() => setColor(c)}
            />
          ))}
          <label className="ss-stroke">
            <span>Stroke</span>
            <input
              type="range"
              min={1}
              max={12}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
            />
          </label>
        </div>
      )}

      <div className="ss-tool-group ss-actions">
        {mode === "full" && (
          <>
            <button type="button" className="ss-tool ss-ghost" title="Ctrl+Z" onClick={undo}>
              Undo
            </button>
            <button type="button" className="ss-tool ss-ghost" title="Ctrl+Shift+Z" onClick={redo}>
              Redo
            </button>
            <span className="ss-divider" aria-hidden />
          </>
        )}
        <button
          type="button"
          className={`ss-tool ss-warn${tool === "locate" ? " is-active" : ""}`}
          onClick={() => void runLocate()}
          disabled={scanning}
        >
          {scanning ? "Scanning…" : "Locate PII"}
        </button>
        {locateNote && <span className="ss-locate-note">{locateNote}</span>}
        <button
          type="button"
          className="ss-tool ss-warn-soft"
          title="Pixelate every detected item"
          disabled={scanning || piiHits.length === 0}
          onClick={applyAllPii}
        >
          Pixelate all{piiHits.length > 0 ? ` (${piiHits.length})` : ""}
        </button>
        <span className="ss-divider" aria-hidden />
        <button type="button" className="ss-tool ss-primary" title="Ctrl+C" onClick={() => void onCopy()}>
          Copy
        </button>
        <button type="button" className="ss-tool ss-primary" title="Ctrl+S" onClick={() => void onSave()}>
          Save
        </button>
        {onNewScreenshot && (
          <button type="button" className="ss-tool ss-primary" title="New screenshot" onClick={onNewScreenshot}>
            New screenshot
          </button>
        )}
        {actionNote && (
          <span className={`ss-action-note${actionNote.error ? " is-error" : ""}`} role="status">
            {actionNote.text}
          </span>
        )}
      </div>
    </header>
  );
}
