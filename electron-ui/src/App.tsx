import { useCallback, useEffect, useRef, useState } from "react";
import { TextInput } from "./components/TextInput";
import { VoiceSelect } from "./components/VoiceSelect";
import { VolumeSlider } from "./components/VolumeSlider";
import { PlaybackControls } from "./components/PlaybackControls";
import { ProgressBar } from "./components/ProgressBar";
import { SettingsCheckbox } from "./components/SettingsCheckbox";
import { AboutDialog } from "./components/AboutDialog";
import { RecentsSidebar } from "./components/RecentsSidebar";
import { useLibrary } from "./hooks/useLibrary";
import { useAudioPlayer } from "./hooks/useAudioPlayer";
import { useSettings } from "./hooks/useSettings";
import { playClick } from "./lib/sound";
import { DEFAULT_TEXT } from "./constants";
import iconUrl from "./assets/icon.png";

function App() {
  const { settings, updateSetting } = useSettings();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [version, setVersion] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    window.electronAPI?.getAppVersion?.().then(setVersion);
  }, []);

  // Focus the text box on launch and whenever the window regains focus. The
  // textarea's autoFocus fires at React mount, which in Electron happens
  // before the window is shown/focused, so it doesn't stick on its own.
  useEffect(() => {
    textareaRef.current?.focus();
    const onFocus = () => textareaRef.current?.focus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Read settings.text verbatim. DEFAULT_TEXT is seeded into settings once on
  // first launch (see useSettings); after that, the empty string is a legit
  // value the user chose.
  const text = settings.text;
  const setText = useCallback((newText: string) => updateSetting("text", newText), [updateSetting]);

  const getVolume = useCallback(() => settings.volume, [settings.volume]);

  const player = useAudioPlayer(getVolume);
  const { setVolume } = player;

  // Update player volume when slider changes
  useEffect(() => {
    setVolume(settings.volume);
  }, [settings.volume, setVolume]);

  // ---- Library: sidebar recents (files + text sessions) + file→text ----
  const lib = useLibrary();

  // Open/close the sidebar; the main process grows the window by ~20% so the
  // existing content keeps its size.
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((isOpen) => {
      const next = !isOpen;
      window.electronAPI?.setSidebar(next);
      return next;
    });
  }, []);

  // Loading a file or a past session just drops its text into the editor.
  const loadIntoEditor = useCallback(
    (t: string | null) => {
      if (t != null) {
        setText(t);
        textareaRef.current?.focus();
      }
    },
    [setText]
  );

  const onOpenFileDialog = useCallback(async () => {
    loadIntoEditor(await lib.openViaDialog());
  }, [lib, loadIntoEditor]);

  const onPickFile = useCallback(
    async (rec: RecentFile) => {
      loadIntoEditor(await lib.openRecentFile(rec));
    },
    [lib, loadIntoEditor]
  );

  const onPickSession = useCallback(
    (rec: RecentSession) => {
      loadIntoEditor(lib.loadSession(rec));
    },
    [lib, loadIntoEditor]
  );

  const handlePlayPause = () => {
    // Save to recents only on the start transition (not pause/resume) with non-empty text.
    if (!player.isPlaying && text.trim()) {
      lib.addSession(text, settings.voice, settings.language);
    }
    player.play(text, settings.voice, settings.language);
  };

  // Keyboard-driven "speak now": Enter (or ⌘/Ctrl+Enter) speaks the text;
  // Shift+Enter inserts a newline. The text stays in the box so the spoken
  // chunk can be highlighted & auto-scrolled while it plays.
  const speak = useCallback(() => {
    if (!text.trim()) return;
    lib.addSession(text, settings.voice, settings.language);
    playClick();
    player.play(text, settings.voice, settings.language, { forceRestart: true });
  }, [text, settings.voice, settings.language, player, lib]);

  // Text captured by the macOS "Read out loud" Service: drop it into the
  // editor and speak it immediately.
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onExternalSpeak) return;
    return api.onExternalSpeak(({ text: incoming }) => {
      // Copied selections (esp. from web pages) carry junk: hidden/zero-width
      // chars, tabs, and block whitespace. Normalize to clean, speakable text.
      const t = incoming
        .replace(/\r\n?/g, "\n")
        // eslint-disable-next-line no-control-regex -- strip control & zero-width chars from copied text
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B-\u200D\uFEFF]/g, "")
        .replace(/[ \t]+/g, " ")
        .replace(/[ \t]*\n[ \t]*/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      if (!t) return;
      setText(t);
      lib.addSession(t, settings.voice, settings.language);
      player.play(t, settings.voice, settings.language, { forceRestart: true });
    });
  }, [settings.voice, settings.language, player, setText, lib]);

  // Drag-and-drop a file anywhere on the content → load its text into the editor.
  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) loadIntoEditor(await lib.openDroppedFile(file));
    },
    [lib, loadIntoEditor]
  );

  // Keep the latest handlers in refs so the keydown listener below can call
  // them without re-subscribing. handlePlayPause is recreated every render,
  // so this runs after every render.
  const playPauseRef = useRef(handlePlayPause);
  const skipRef = useRef(player.canDownload ? player.skip : null);
  useEffect(() => {
    playPauseRef.current = handlePlayPause;
    skipRef.current = player.canDownload ? player.skip : null;
  });

  // Esc returns focus to the text box, or closes the About panel. ⌘/Ctrl+L
  // focuses it with everything selected, so a paste replaces the content
  // without touching the mouse. Space plays/pauses and ←/→ skip 5 s, like a
  // video player, unless focus is somewhere that takes typing (text box,
  // inputs, selects) or a dialog or menu is open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        textareaRef.current?.focus();
        textareaRef.current?.select();
        return;
      }
      if (e.key === "Escape") {
        if (aboutOpen) {
          setAboutOpen(false);
        } else {
          textareaRef.current?.focus();
        }
        return;
      }
      if (e.key !== " " && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (aboutOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("textarea, input, select, [contenteditable], [role=dialog], [role=menu]")
      ) {
        return;
      }
      // Also stops a focused button from being clicked by the same keypress.
      e.preventDefault();
      if (e.key === " ") {
        if (!e.repeat) playPauseRef.current();
      } else {
        skipRef.current?.(e.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aboutOpen]);

  const openExternal = useCallback((url: string) => {
    window.electronAPI?.openExternal?.(url);
  }, []);

  const handleQuit = () => {
    window.electronAPI?.quit();
  };

  const controlsDisabled = player.isPlaying && !player.isPaused;

  // The Electron main window is only frameless on macOS (titleBarStyle:
  // "hiddenInset"). On Windows/Linux the OS draws a real title bar, so making
  // the top strip a drag region would intercept clicks and "fight" the user.
  const isMacFrameless = window.electronAPI?.platform === "darwin";
  const topStripStyle = isMacFrameless
    ? ({ WebkitAppRegion: "drag" } as React.CSSProperties)
    : undefined;
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden">
      {/* Full-width top: drag strip + header (the sidebar sits below this) */}
      <div className="px-5">
        <div className="h-8 w-full" style={topStripStyle} />
        <div className="mb-4 flex items-center justify-between">
          <h1 className="flex items-center gap-2.5 text-lg">
            <img src={iconUrl} alt="Out Loud" className="h-7 w-7" />
            Out Loud
          </h1>
        </div>
      </div>

      {/* Row: hidden-by-default sidebar | normal-mode content */}
      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <RecentsSidebar
            recents={lib.recents}
            onOpenFileDialog={onOpenFileDialog}
            onPickFile={onPickFile}
            onPickSession={onPickSession}
            onRemove={lib.removeRecent}
          />
        )}

        <div
          className="relative flex min-h-0 flex-1 flex-col px-5 pb-5"
          onDragEnter={(e) => {
            e.preventDefault();
            dragDepth.current += 1;
            setDragging(true);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={() => {
            dragDepth.current -= 1;
            if (dragDepth.current <= 0) setDragging(false);
          }}
          onDrop={onDrop}
        >
          {/* Subtle sidebar toggle: a slim handle in the left gutter (so it
              doesn't shift the content). ‹ collapses, › reveals. */}
          <button
            onClick={toggleSidebar}
            aria-label={sidebarOpen ? "Hide recents" : "Show recents"}
            aria-pressed={sidebarOpen}
            title="Recent files & sessions"
            style={noDrag}
            className="absolute bottom-0 left-0 top-0 z-10 flex w-5 items-center justify-center text-gray-600 opacity-70 transition-all duration-200 hover:bg-gray-800/40 hover:text-gray-300 hover:opacity-100"
          >
            <span className="text-sm leading-none">{sidebarOpen ? "‹" : "›"}</span>
          </button>

          {/* Main content */}
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 items-stretch gap-3">
              <div className="flex min-h-0 flex-1 flex-col">
                <TextInput
                  value={text}
                  onChange={setText}
                  // The box stays editable while audio plays, so you can type the
                  // next line before the last one finishes.
                  highlightChunk={settings.highlightChunk}
                  currentChunkIndex={player.currentChunkIndex}
                  totalChunks={player.totalChunks}
                  isPlaying={player.isPlaying}
                  exampleText={DEFAULT_TEXT}
                  onSpeak={speak}
                  inputRef={textareaRef}
                />
                <VoiceSelect
                  language={settings.language}
                  voice={settings.voice}
                  onLanguageChange={(lang) => updateSetting("language", lang)}
                  onVoiceChange={(v) => updateSetting("voice", v)}
                  disabled={controlsDisabled}
                />
                <PlaybackControls
                  isPlaying={player.isPlaying}
                  isPaused={player.isPaused}
                  canDownload={player.canDownload}
                  isExporting={player.isExporting}
                  exportProgress={player.chunkProgress}
                  onPlayPause={handlePlayPause}
                  onDownload={player.download}
                  onCancelExport={player.cancelExport}
                />
              </div>

              {/* Volume slider */}
              <VolumeSlider value={settings.volume} onChange={(v) => updateSetting("volume", v)} />
            </div>

            {/* Error banner — TTS failures and file-open failures */}
            {(player.error || lib.error) && (
              <div
                role="alert"
                className="mt-3 flex max-h-32 items-start justify-between gap-3 overflow-auto rounded-md border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200"
              >
                <div className="min-w-0">
                  <div className="mb-1 font-semibold text-red-100">
                    {player.error ? "TTS error" : "Couldn't open file"}
                  </div>
                  <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-snug">
                    {player.error || lib.error}
                  </pre>
                </div>
                {lib.error && !player.error && (
                  <button
                    onClick={lib.clearError}
                    className="shrink-0 text-red-300 hover:text-red-100"
                  >
                    ✕
                  </button>
                )}
              </div>
            )}

            {/* Progress section */}
            <ProgressBar
              chunkProgress={player.chunkProgress}
              playProgress={player.playProgress}
              stats={player.stats}
              onSeek={player.canDownload ? player.seek : undefined}
            />

            {/* Screen-reader status */}
            <div className="sr-only" role="status" aria-live="polite">
              {player.error
                ? "Error generating speech"
                : !player.isPlaying
                  ? ""
                  : player.chunkProgress < 100
                    ? "Generating speech"
                    : "Speaking"}
            </div>
          </div>

          {/* Footer */}
          <div className="mt-auto flex items-center justify-between pt-2">
            <div className="mt-3 flex flex-col gap-2">
              <SettingsCheckbox
                label="Highlight & auto-scroll current text"
                checked={settings.highlightChunk}
                onChange={(checked) => updateSetting("highlightChunk", checked)}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setAboutOpen(true)}
                aria-label="Help and about"
                title="Help & About"
                className="h-[38px] w-[38px] cursor-pointer rounded-md border border-gray-600/50 bg-gray-700/80 text-xs font-medium text-gray-300 transition-all duration-200 hover:border-gray-500/50 hover:bg-gray-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-gray-500/30 active:bg-gray-700"
              >
                ?
              </button>
              <button
                onClick={handleQuit}
                className="h-[38px] w-[50px] cursor-pointer rounded-md border border-gray-600/50 bg-gray-700/80 py-2.5 text-xs font-medium text-gray-300 transition-all duration-200 hover:border-gray-500/50 hover:bg-gray-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-gray-500/30 active:bg-gray-700"
              >
                Quit
              </button>
            </div>
          </div>

          {/* Drop overlay — full-bleed, no border/radius */}
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-indigo-950/60 text-sm font-medium text-indigo-100">
              Drop a TXT, EPUB, or PDF to load its text
            </div>
          )}
        </div>
      </div>

      <AboutDialog
        open={aboutOpen}
        version={version}
        onClose={() => setAboutOpen(false)}
        onOpen={openExternal}
      />
    </div>
  );
}

export default App;
