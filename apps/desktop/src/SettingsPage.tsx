import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { minimizeAppWindow } from "./windowDrag";
import {
  formatHotkeyLabel,
  hotkeyFromEvent,
  type FrostsnipSettings,
  type ThemeMode,
} from "./settings";

type Props = {
  settings: FrostsnipSettings;
  /** Shortcut that is actually registered right now */
  activeHotkeyLabel: string;
  onChange: (next: FrostsnipSettings) => void;
  onBack: () => void;
  onTestCapture: () => void;
};

type AutostartState = { supported: boolean; enabled: boolean; packaged: boolean };

export function SettingsPage({ settings, activeHotkeyLabel, onChange, onBack, onTestCapture }: Props) {
  const [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState(settings);
  const [autostart, setAutostart] = useState<AutostartState | null>(null);
  const [autostartError, setAutostartError] = useState("");

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke<AutostartState>("get_autostart")
      .then(setAutostart)
      .catch(() => setAutostart(null));
  }, []);

  const toggleAutostart = async (enabled: boolean) => {
    setAutostartError("");
    try {
      setAutostart(await invoke<AutostartState>("set_autostart", { enabled }));
    } catch (err) {
      setAutostartError(err instanceof Error ? err.message : String(err));
    }
  };

  const savedHotkeyLabel = formatHotkeyLabel(settings.hotkey);
  const hotkeyFallback = activeHotkeyLabel !== savedHotkeyLabel;

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(false);
        return;
      }
      const hk = hotkeyFromEvent(e);
      if (!hk) return;
      setDraft((d) => ({ ...d, hotkey: hk }));
      setRecording(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);

  const patch = <K extends keyof FrostsnipSettings>(key: K, value: FrostsnipSettings[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const save = () => {
    onChange(draft);
    onBack();
  };

  return (
    <div className={`fs-settings theme-${draft.theme}`} data-tauri-drag-region>
      <header className="fs-settings-top" data-tauri-drag-region>
        <button type="button" className="fs-link" onClick={onBack}>
          ← Back
        </button>
        <h1 data-tauri-drag-region>Settings</h1>
        <div className="fs-settings-actions">
          <button type="button" className="fs-primary-sm" onClick={save}>
            Save
          </button>
          <button
            type="button"
            className="fs-win-btn"
            aria-label="Minimize"
            title="Minimize"
            onClick={() => void minimizeAppWindow()}
          >
            &#8211;
          </button>
          <button type="button" className="fs-win-btn fs-win-close" aria-label="Close" title="Back" onClick={onBack}>
            &#10005;
          </button>
        </div>
      </header>

      <div className="fs-settings-body">
        <section className="fs-card">
          <h2>Screenshot</h2>
          <p className="fs-muted">Global hotkey works even when frostSnip is in the tray.</p>

          <label className="fs-field">
            <span>Keyboard shortcut</span>
            <div className="fs-hotkey-row">
              <kbd className={recording ? "is-recording" : ""}>
                {recording ? "Press keys…" : formatHotkeyLabel(draft.hotkey)}
              </kbd>
              <button type="button" className="fs-secondary" onClick={() => setRecording(true)}>
                Change
              </button>
            </div>
          </label>
          {hotkeyFallback && (
            <p className="fs-muted fs-warning">
              {savedHotkeyLabel} is used by another app.{" "}
              {activeHotkeyLabel === "No shortcut"
                ? "No shortcut could be registered."
                : `Using ${activeHotkeyLabel} instead.`}
            </p>
          )}

          <Toggle
            label="Auto Locate PII after snip"
            checked={draft.autoLocatePii}
            onChange={(v) => patch("autoLocatePii", v)}
          />
          <Toggle
            label="Also copy to clipboard when saving"
            checked={draft.copyOnSave}
            onChange={(v) => patch("copyOnSave", v)}
          />
          {autostart?.supported && (
            <Toggle
              label="Start with Windows (in the tray)"
              checked={autostart.enabled}
              onChange={(v) => void toggleAutostart(v)}
            />
          )}
          {autostart?.packaged && (
            <p className="fs-muted">
              To start frostSnip with Windows, turn it on in Settings › Apps › Startup.
            </p>
          )}
          {autostartError && <p className="fs-muted fs-warning">{autostartError}</p>}

          <button type="button" className="fs-secondary fs-test" onClick={onTestCapture}>
            Test screenshot now
          </button>
        </section>

        <section className="fs-card">
          <h2>Appearance</h2>
          <label className="fs-field">
            <span>Theme</span>
            <div className="fs-segment">
              {(["light", "dark"] as ThemeMode[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={draft.theme === t ? "is-on" : ""}
                  onClick={() => patch("theme", t)}
                >
                  {t === "light" ? "Light" : "Dark"}
                </button>
              ))}
            </div>
          </label>
          <Toggle
            label="Keep snip bar always on top"
            checked={draft.alwaysOnTop}
            onChange={(v) => patch("alwaysOnTop", v)}
          />
        </section>

        <section className="fs-card">
          <h2>About</h2>
          <p className="fs-muted">
            frostSnip · privacy-first snipping · OCR stays on your PC · v{__APP_VERSION__}
          </p>
        </section>
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="fs-toggle">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={checked ? "on" : ""}
        onClick={() => onChange(!checked)}
      />
    </label>
  );
}
