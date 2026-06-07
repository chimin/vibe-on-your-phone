import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { OutputLine, KiloStatus, Scripts } from '../types';
import { useGitChanged } from '../hooks/useGitChanged';

const STORAGE_KEY = 'kilo-run-id';
const CLI_STORAGE_KEY = 'sra-cli-choice';
const BUTTON_POS_KEY = 'sra-btn-pos';
const getSessionKey = (cli: CliChoice) => `sra-session-${cli}`;

type CliChoice = 'kilo' | 'claude';
type PopupTab = 'command' | 'scripts' | 'git' | 'project';

const CLI_CONFIG: Record<CliChoice, { label: string; color: string }> = {
  kilo:   { label: 'kilo',   color: '#d97706' },
  claude: { label: 'claude', color: '#7c3aed' },
};

interface ClaudeSession {
  id: string;
  name: string;
  timestamp: string;
}

function formatDuration(ms: number): string {
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)} sec`;
  const mins = Math.floor(secs / 60);
  const remainSecs = Math.round(secs % 60);
  if (mins < 60) return remainSecs > 0 ? `${mins} min ${remainSecs} sec` : `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remainMins = mins % 60;
  return remainMins > 0 ? `${hrs} hr ${remainMins} min` : `${hrs} hr`;
}

const gitStatusColor = (status: string) => {
  if (status.includes('M')) return '#f59e0b';
  if (status.includes('A')) return '#22c55e';
  if (status.includes('D')) return '#ef4444';
  if (status.includes('?')) return '#6b7280';
  return '#d4d4d4';
};

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|bmp|ico|tiff?)$/i;

interface Props {
  onOutput: (line: OutputLine) => void;
  onReset: () => void;
  onStatusChange: (status: KiloStatus) => void;
  projectDir: string;
  scripts: Scripts | null;
  runningScripts: Set<string>;
  onSelectScript: (name: string) => void;
  onOpenDiff: (file: string, diff: string, imageData?: { current: string | null; old: string | null }) => void;
  onCloseDiffs: () => void;
  projects: string[];
  defaultProject: string;
  selectedProject: string;
  onSelectProject: (p: string) => void;
  onShowToast: (msg: string) => void;
}

export function MessageButton({
  onOutput, onReset, onStatusChange, projectDir,
  scripts, runningScripts, onSelectScript,
  onOpenDiff, onCloseDiffs,
  projects, defaultProject, selectedProject, onSelectProject, onShowToast,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PopupTab>('command');
  const [text, setText] = useState('');
  const [cli, setCli] = useState<CliChoice>(
    () => (localStorage.getItem(CLI_STORAGE_KEY) ?? 'kilo') as CliChoice
  );
  const [status, setStatus] = useState<KiloStatus>('idle');
  const [sessions, setSessions] = useState<ClaudeSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [selectedSession, setSelectedSession] = useState<string>(
    () => {
      const initialCli = (localStorage.getItem(CLI_STORAGE_KEY) ?? 'kilo') as CliChoice;
      return localStorage.getItem(getSessionKey(initialCli)) ?? '';
    }
  );
  const [commitMessage, setCommitMessage] = useState('');
  const [dragging, setDragging] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onlineListenerRef = useRef<(() => void) | null>(null);
  const startTimeRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const hasDraggedRef = useRef(false);

  const [btnPos, setBtnPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem(BUTTON_POS_KEY);
      return saved ? JSON.parse(saved) as { x: number; y: number } : null;
    } catch { return null; }
  });
  const posRef = useRef(btnPos);
  posRef.current = btnPos;

  const getDefaultPos = () => ({
    x: Math.max(0, window.innerWidth / 2 - 16),
    y: Math.max(0, window.innerHeight - 38),
  });
  const actualPos = btnPos ?? getDefaultPos();

  const { files: gitFiles, fetchChanged } = useGitChanged(projectDir);

  const fetchSessions = useCallback(async (forCli: CliChoice) => {
    setSessionsLoading(true);
    try {
      const endpoint = forCli === 'claude'
        ? `/_sra/_api/claude/sessions?projectDir=${encodeURIComponent(projectDir)}`
        : `/_sra/_api/kilo/sessions?projectDir=${encodeURIComponent(projectDir)}`;
      const res = await fetch(endpoint);
      if (res.ok) {
        const list = await res.json() as ClaudeSession[];
        setSessions(list);
        const saved = localStorage.getItem(getSessionKey(forCli)) ?? '';
        if (saved && list.find((s) => s.id === saved)) {
          setSelectedSession(saved);
        } else if (saved) {
          localStorage.removeItem(getSessionKey(forCli));
          setSelectedSession('');
        }
      }
    } catch {}
    setSessionsLoading(false);
  }, [projectDir]);

  const handleCliChange = useCallback((choice: CliChoice) => {
    setCli(choice);
    localStorage.setItem(CLI_STORAGE_KEY, choice);
    setSessions([]);
    setSelectedSession(localStorage.getItem(getSessionKey(choice)) ?? '');
    fetchSessions(choice);
  }, [fetchSessions]);

  const setAndReportStatus = useCallback((s: KiloStatus) => {
    setStatus(s);
    onStatusChange(s);
  }, [onStatusChange]);

  const connectToRun = useCallback(async (runId: string, isReconnect: boolean) => {
    if (isReconnect) {
      onReset();
      setAndReportStatus('reconnecting');
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/_sra/_api/kilo/output/${runId}`, {
        signal: controller.signal,
      });

      if (!res.ok || !res.body) throw new Error('stream unavailable');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      setAndReportStatus('running');

      const read = (): Promise<void> =>
        reader.read().then(({ done, value }) => {
          if (done) {
            const elapsed = Date.now() - startTimeRef.current;
            onOutput({ type: 'meta', text: `Completed in ${formatDuration(elapsed)}`, code: 0 });
            setAndReportStatus('idle');
            activeRunIdRef.current = null;
            localStorage.removeItem(STORAGE_KEY);
            return;
          }
          const chunk = decoder.decode(value);
          for (const part of chunk.split('\n\n').filter(Boolean)) {
            if (!part.startsWith('data: ')) continue;
            const data = JSON.parse(part.slice(6)) as OutputLine;
            if (data.type === 'exit') {
              const elapsed = Date.now() - startTimeRef.current;
              onOutput({ type: 'meta', text: `Completed in ${formatDuration(elapsed)}`, code: data.code });
              setAndReportStatus('idle');
              activeRunIdRef.current = null;
              localStorage.removeItem(STORAGE_KEY);
              return;
            }
            onOutput(data);
          }
          return read();
        });

      await read();
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setAndReportStatus('disconnected');
      scheduleRetry(runId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onOutput, onReset, setAndReportStatus]);

  const cancelRetry = useCallback(() => {
    if (retryRef.current) { clearTimeout(retryRef.current); retryRef.current = null; }
    if (onlineListenerRef.current) {
      window.removeEventListener('online', onlineListenerRef.current);
      onlineListenerRef.current = null;
    }
  }, []);

  const scheduleRetry = useCallback((runId: string, delayMs = 3000) => {
    cancelRetry();
    const attempt = () => {
      if (activeRunIdRef.current === runId) connectToRun(runId, true);
    };
    onlineListenerRef.current = attempt;
    window.addEventListener('online', attempt, { once: true });
    retryRef.current = setTimeout(attempt, delayMs);
  }, [cancelRetry, connectToRun]);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    activeRunIdRef.current = saved;
    startTimeRef.current = Date.now();
    connectToRun(saved, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchSessions(cli);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (open) {
      setActiveTab('command');
      const saved = localStorage.getItem(getSessionKey(cli)) ?? '';
      if (saved) setSelectedSession(saved);
      setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, [open, cli]);

  useEffect(() => {
    if (open && activeTab === 'git') fetchChanged();
  }, [open, activeTab, fetchChanged]);

  const handleSend = async () => {
    if (!text.trim() || status === 'running' || status === 'reconnecting') return;

    const commandText = text;
    setOpen(false);
    setText('');
    onOutput({ type: 'command', text: `[${cli}] > ${commandText}` });
    startTimeRef.current = Date.now();
    setAndReportStatus('running');

    try {
      const body: Record<string, string> = { text: commandText, projectDir, cli };
      if (selectedSession) {
        body.sessionId = selectedSession;
        localStorage.setItem(getSessionKey(cli), selectedSession);
      } else {
        localStorage.removeItem(getSessionKey(cli));
      }
      const res = await fetch('/_sra/_api/kilo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json();
        onOutput({ type: 'stderr', text: (err as { error: string }).error });
        return;
      }

      const { runId } = await res.json() as { runId: string };
      activeRunIdRef.current = runId;
      localStorage.setItem(STORAGE_KEY, runId);
      await connectToRun(runId, false);
    } catch (err) {
      onOutput({ type: 'stderr', text: (err as Error).message });
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    cancelRetry();
    activeRunIdRef.current = null;
    localStorage.removeItem(STORAGE_KEY);
    setAndReportStatus('idle');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFileClick = async (file: string) => {
    setOpen(false);
    try {
      if (IMAGE_EXTENSIONS.test(file)) {
        const res = await fetch(`/_sra/_api/git/image-diff?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(file)}`);
        if (res.ok) {
          const data = await res.json() as { current: string | null; old: string | null };
          onOpenDiff(file, '', { current: data.current, old: data.old });
        }
      } else {
        const res = await fetch(`/_sra/_api/git/diff?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(file)}`);
        if (res.ok) {
          const data = await res.json() as { diff: string };
          onOpenDiff(file, data.diff);
        }
      }
    } catch {}
  };

  const handleCommit = async () => {
    if (!commitMessage.trim()) return;
    const msg = commitMessage.trim();
    setOpen(false);
    setCommitMessage('');
    onOutput({ type: 'command', variant: 'git', text: `git commit -m "${msg}"` });
    onStatusChange('running');
    const startTime = Date.now();
    let exitCode = 0;
    try {
      const res = await fetch('/_sra/_api/git/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, projectDir }),
      });
      if (!res.ok) {
        const err = await res.json() as { error: string };
        onOutput({ type: 'stderr', text: err.error });
        exitCode = 1;
      } else {
        const { output } = await res.json() as { output: string };
        if (output) onOutput({ type: 'stdout', text: output + '\n' });
        onCloseDiffs();
      }
    } catch (err) {
      onOutput({ type: 'stderr', text: (err as Error).message });
      exitCode = 1;
    } finally {
      const elapsed = Date.now() - startTime;
      onOutput({ type: 'meta', text: `Completed in ${formatDuration(elapsed)}`, code: exitCode });
      onStatusChange('idle');
    }
  };

  const startDrag = (startX: number, startY: number) => {
    hasDraggedRef.current = false;
    const origX = actualPos.x;
    const origY = actualPos.y;

    const move = (clientX: number, clientY: number) => {
      const dx = clientX - startX;
      const dy = clientY - startY;
      if (!hasDraggedRef.current && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        hasDraggedRef.current = true;
        setDragging(true);
      }
      if (hasDraggedRef.current) {
        setBtnPos({
          x: Math.max(0, Math.min(window.innerWidth - 32, origX + dx)),
          y: Math.max(0, Math.min(window.innerHeight - 32, origY + dy)),
        });
      }
    };

    const end = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      setDragging(false);
      if (hasDraggedRef.current && posRef.current) {
        localStorage.setItem(BUTTON_POS_KEY, JSON.stringify(posRef.current));
      }
    };

    const onMouseMove = (ev: MouseEvent) => move(ev.clientX, ev.clientY);
    const onMouseUp = () => end();
    const onTouchMove = (ev: TouchEvent) => {
      ev.preventDefault();
      const t = ev.touches[0];
      move(t.clientX, t.clientY);
    };
    const onTouchEnd = () => end();

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    startDrag(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    startDrag(t.clientX, t.clientY);
  };

  const handleClick = () => {
    if (!hasDraggedRef.current) setOpen((v) => !v);
  };

  const busy = status === 'running' || status === 'reconnecting' || status === 'disconnected';

  const tabStyle = (tab: PopupTab) => ({
    flex: 1,
    padding: '6px 4px',
    borderRadius: '4px',
    border: 'none' as const,
    cursor: 'pointer' as const,
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    background: activeTab === tab ? '#4f46e5' : 'transparent',
    color: activeTab === tab ? '#fff' : '#666',
    transition: 'background 0.15s, color 0.15s',
  });

  return (
    <>
      <div style={{ position: 'fixed', left: actualPos.x, top: actualPos.y, zIndex: 1000 }}>
        <button
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
          onClick={handleClick}
          style={{
            width: '32px',
            height: '32px',
            borderRadius: '6px',
            background: '#4f46e5',
            color: '#fff',
            border: 'none',
            cursor: dragging ? 'grabbing' : 'grab',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
          </svg>
        </button>
      </div>

      {open && createPortal(
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 999 }}
            onClick={() => setOpen(false)}
          />
          <div
            ref={popupRef}
            style={{
              position: 'fixed',
              bottom: 0,
              left: 0,
              right: 0,
              background: '#1e1e1e',
              borderRadius: '12px 12px 0 0',
              boxShadow: '0 -4px 20px rgba(0,0,0,0.4)',
              padding: '8px',
              maxHeight: '80vh',
              display: 'flex',
              flexDirection: 'column',
              zIndex: 1001,
            }}
          >
            {/* Command tab */}
            {activeTab === 'command' && (
              <>
                <div style={{ marginBottom: '6px' }}>
                  <select
                    value={selectedSession}
                    disabled={sessionsLoading}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSelectedSession(v);
                      if (v) localStorage.setItem(getSessionKey(cli), v);
                      else localStorage.removeItem(getSessionKey(cli));
                    }}
                    style={{
                      width: '100%',
                      background: '#111',
                      color: '#d4d4d4',
                      border: '1px solid #333',
                      borderRadius: '4px',
                      padding: '4px 6px',
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="">{sessionsLoading ? 'Loading sessions…' : 'New session'}</option>
                    {sessions.map((s) => {
                      const date = s.timestamp ? new Date(s.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                      const label = s.name || s.id.slice(0, 8);
                      return (
                        <option key={s.id} value={s.id}>
                          {date ? `${date} — ` : ''}{label}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <textarea
                  ref={textareaRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Enter command... (Ctrl+Enter to send)"
                  disabled={busy}
                  rows={6}
                  style={{
                    width: '100%',
                    background: '#111',
                    color: '#d4d4d4',
                    border: '1px solid #333',
                    borderRadius: '4px',
                    padding: '6px',
                    fontFamily: 'monospace',
                    fontSize: '13px',
                    resize: 'none',
                    boxSizing: 'border-box',
                    flexShrink: 0,
                  }}
                />
                <div style={{ marginTop: '6px', display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <div style={{ display: 'flex', background: '#111', borderRadius: '4px', padding: '1px', gap: '1px', flexShrink: 0 }}>
                    {(['kilo', 'claude'] as CliChoice[]).map((c) => (
                      <button
                        key={c}
                        onClick={() => handleCliChange(c)}
                        style={{
                          padding: '3px 10px',
                          borderRadius: '3px',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '11px',
                          fontWeight: 600,
                          background: cli === c ? '#4f46e5' : 'transparent',
                          color: cli === c ? '#fff' : '#666',
                          transition: 'background 0.15s, color 0.15s',
                        }}
                      >
                        {CLI_CONFIG[c].label}
                      </button>
                    ))}
                  </div>
                  <div style={{ flex: 1 }} />
                  {busy ? (
                    <button
                      onClick={handleStop}
                      style={{ padding: '4px 12px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 600, fontSize: '12px' }}
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      onClick={handleSend}
                      disabled={!text.trim()}
                      style={{ padding: '4px 12px', background: text.trim() ? '#4f46e5' : '#333', color: '#fff', border: 'none', borderRadius: '4px', cursor: text.trim() ? 'pointer' : 'not-allowed', fontWeight: 600, fontSize: '12px' }}
                    >
                      Send
                    </button>
                  )}
                </div>
              </>
            )}

            {/* Scripts tab */}
            {activeTab === 'scripts' && (
              <>
                {!scripts || Object.keys(scripts).length === 0 ? (
                  <div style={{ padding: '12px', color: '#aaa', fontSize: '13px' }}>No scripts available</div>
                ) : (
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, overflow: 'auto' }}>
                    {Object.keys(scripts).map((name) => (
                      <li key={name}>
                        <button
                          onClick={() => { onSelectScript(name); setOpen(false); }}
                          disabled={runningScripts.has(name)}
                          style={{
                            display: 'block',
                            width: '100%',
                            padding: '8px 10px',
                            background: 'none',
                            border: 'none',
                            color: runningScripts.has(name) ? '#666' : '#d4d4d4',
                            textAlign: 'left',
                            cursor: runningScripts.has(name) ? 'not-allowed' : 'pointer',
                            fontSize: '13px',
                          }}
                        >
                          {name}
                          {runningScripts.has(name) && ' (running)'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {/* Git tab */}
            {activeTab === 'git' && (
              <>
                {gitFiles.length === 0 ? (
                  <div style={{ padding: '12px', color: '#aaa', fontSize: '13px' }}>No changed files</div>
                ) : (
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, overflow: 'auto', marginBottom: '6px' }}>
                    {gitFiles.map((f, i) => (
                      <li key={i}>
                        <button
                          onClick={() => handleFileClick(f.file)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            width: '100%',
                            padding: '6px 10px',
                            background: 'none',
                            border: 'none',
                            color: '#d4d4d4',
                            textAlign: 'left',
                            cursor: 'pointer',
                            fontSize: '13px',
                            fontFamily: 'monospace',
                          }}
                        >
                          <span style={{ color: gitStatusColor(f.status), fontSize: '11px', minWidth: '16px', textAlign: 'center', flexShrink: 0 }}>{f.status}</span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.file}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {gitFiles.length > 0 && (
                  <div style={{ display: 'flex', gap: '6px', borderTop: '1px solid #333', paddingTop: '6px', flexShrink: 0 }}>
                    <input
                      type="text"
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleCommit(); }}
                      placeholder="Commit message..."
                      style={{ flex: 1, background: '#111', color: '#d4d4d4', border: '1px solid #333', borderRadius: '4px', padding: '4px 8px', fontFamily: 'monospace', fontSize: '12px' }}
                    />
                    <button
                      onClick={handleCommit}
                      disabled={!commitMessage.trim()}
                      style={{ padding: '4px 12px', background: commitMessage.trim() ? '#4f46e5' : '#333', color: '#fff', border: 'none', borderRadius: '4px', cursor: commitMessage.trim() ? 'pointer' : 'not-allowed', fontWeight: 600, fontSize: '12px', whiteSpace: 'nowrap' }}
                    >
                      Commit
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Project tab */}
            {activeTab === 'project' && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, overflow: 'auto' }}>
                {[defaultProject, ...projects.filter((p) => p !== defaultProject)].map((p) => {
                  const isActive = p === (selectedProject || defaultProject);
                  return (
                    <li key={p}>
                      <button
                        onClick={() => {
                          const val = p === defaultProject ? '' : p;
                          onSelectProject(val);
                          setOpen(false);
                          onShowToast(`Switched to ${p.split('/').pop()}`);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '8px 10px',
                          background: isActive ? '#1a1a2e' : 'none',
                          border: 'none',
                          borderLeft: `3px solid ${isActive ? '#4f46e5' : 'transparent'}`,
                          color: isActive ? '#a5b4fc' : '#d4d4d4',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontSize: '13px',
                          fontFamily: 'monospace',
                        }}
                      >
                        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.split('/').pop()}</span>
                        {p === defaultProject && <span style={{ fontSize: '10px', color: '#555', flexShrink: 0 }}>default</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Tab bar at bottom */}
            <div style={{ display: 'flex', gap: '2px', marginTop: '8px', background: '#111', borderRadius: '4px', padding: '2px', flexShrink: 0 }}>
              <button style={tabStyle('command')} onClick={() => setActiveTab('command')}>Command</button>
              <button style={tabStyle('scripts')} onClick={() => setActiveTab('scripts')}>Scripts</button>
              <button style={tabStyle('git')} onClick={() => setActiveTab('git')}>Git</button>
              <button style={tabStyle('project')} onClick={() => setActiveTab('project')}>Project</button>
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  );
}
