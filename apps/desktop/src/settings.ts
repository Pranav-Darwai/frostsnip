export type ThemeMode = "light" | "dark";

export type FrostsnipSettings = {
  /** Tauri global-shortcut string, e.g. CommandOrControl+Shift+F */
  hotkey: string;
  theme: ThemeMode;
  /** Keep snip bar above other windows */
  alwaysOnTop: boolean;
  /** After snip opens editor, auto-run Locate PII */
  autoLocatePii: boolean;
  /** Also copy the image to the clipboard after saving it from the editor */
  copyOnSave: boolean;
};

export const DEFAULT_SETTINGS: FrostsnipSettings = {
  hotkey: "CommandOrControl+Shift+F",
  theme: "light",
  alwaysOnTop: true,
  autoLocatePii: false,
  copyOnSave: true,
};

const STORAGE_KEY = "frostsnip.settings.v1";

const LEGACY_HOTKEYS = new Set([
  "CommandOrControl+Shift+R",
  "Ctrl+Shift+R",
  "Control+Shift+R",
  "CommandOrControl+Shift+S",
  "Ctrl+Shift+S",
]);

export function loadSettings(): FrostsnipSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<FrostsnipSettings>;
    const merged: FrostsnipSettings = {
      hotkey: parsed.hotkey ?? DEFAULT_SETTINGS.hotkey,
      theme: parsed.theme === "dark" ? "dark" : "light",
      alwaysOnTop: parsed.alwaysOnTop ?? DEFAULT_SETTINGS.alwaysOnTop,
      autoLocatePii: parsed.autoLocatePii ?? DEFAULT_SETTINGS.autoLocatePii,
      copyOnSave: parsed.copyOnSave ?? DEFAULT_SETTINGS.copyOnSave,
    };
    // Upgrade old defaults so Ctrl+Shift+F is always the app hotkey
    if (!merged.hotkey || LEGACY_HOTKEYS.has(merged.hotkey)) {
      merged.hotkey = DEFAULT_SETTINGS.hotkey;
      saveSettings(merged);
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: FrostsnipSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

/** Human-readable label for UI */
export function formatHotkeyLabel(hotkey: string): string {
  return hotkey
    .replace(/CommandOrControl/gi, "Ctrl")
    .replace(/Super/gi, "Win")
    .replace(/Command/gi, "Cmd")
    .replace(/Control/gi, "Ctrl");
}

const NAMED_KEYS = new Set([
  "Space",
  "Enter",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Minus",
  "Equal",
  "Comma",
  "Period",
  "Slash",
  "Backslash",
  "Semicolon",
  "Quote",
  "Backquote",
  "BracketLeft",
  "BracketRight",
  "PrintScreen",
]);

/**
 * Key name from the physical key (`e.code`), so Shift+1 records "1" rather than "!",
 * which the global-shortcut parser cannot register.
 */
function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  if (code.startsWith("Arrow")) return code.slice(5);
  if (NAMED_KEYS.has(code)) return code;
  return null;
}

/** Build Tauri shortcut from a KeyboardEvent during recording */
export function hotkeyFromEvent(e: KeyboardEvent): string | null {
  const key = keyFromCode(e.code);
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("CommandOrControl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const isFunctionKey = /^F\d+$/.test(key) || key === "PrintScreen";
  if (parts.length === 0 && !isFunctionKey) return null;
  parts.push(key);
  return parts.join("+");
}
