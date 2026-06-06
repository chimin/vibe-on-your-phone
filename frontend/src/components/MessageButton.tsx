import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { OutputLine, KiloStatus } from '../types';

const STORAGE_KEY = 'kilo-run-id';
const CLI_STORAGE_KEY = 'sra-cli-choice';
const getSessionKey = (cli: CliChoice) => `sra-session-${cli}`;

type CliChoice = 'kilo' | 'claude';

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

interface Props {
  onOutput: (line: OutputLine) => void;
  onReset: () => void;
  onStatusChange: (status: KiloStatus) => void;
  projectDir: string;
}

export function MessageButton({ onOutput, onReset, onStatusChange, projectDir }: Props) {
  const [open, setOpen] = useState(false);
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
  const abortRef = useRef<AbortController | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onlineListenerRef = useRef<(() => void) | null>(null);
  const startTimeRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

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
        // Restore the last selected session for this CLI if it still exists
        const saved = localStorage.getItem(getSessionKey(forCli)) ?? '';
        if (saved && list.find((s) => s.id === saved)) {
          setSelectedSession(saved);
        } else if (saved) {
          // Saved session no longer exists, clear it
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
      // Connection lost — kilo may still be running in the background
      setAndReportStatus('disconnected');
      scheduleRetry(runId);
    }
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

    // Fire immediately when browser regains network
    onlineListenerRef.current = attempt;
    window.addEventListener('online', attempt, { once: true });

    // Fallback: poll every delayMs in case the online event doesn't fire
    retryRef.current = setTimeout(attempt, delayMs);
  }, [cancelRetry, connectToRun]);

  // On mount, reconnect to any in-progress run (reset + replay to avoid duplicating persisted output)
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    activeRunIdRef.current = saved;
    startTimeRef.current = Date.now();
    connectToRun(saved, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Eagerly load sessions on mount so they're ready when the popup first opens
  useEffect(() => {
    fetchSessions(cli);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restore last selected session when popup opens or CLI changes
  useEffect(() => {
    if (open) {
      const saved = localStorage.getItem(getSessionKey(cli)) ?? '';
      if (saved) setSelectedSession(saved);
    }
  }, [open, cli]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        ref.current && !ref.current.contains(e.target as Node) &&
        popupRef.current && !popupRef.current.contains(e.target as Node)
      ) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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

  const busy = status === 'running' || status === 'reconnecting' || status === 'disconnected';

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '6px',
          background: '#4f46e5',
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0',
        }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
          <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
        </svg>
      </button>

      {open && createPortal(
        <div
          ref={popupRef}
          style={{
            position: 'fixed',
            bottom: '48px',
            left: 0,
            right: 0,
            background: '#1e1e1e',
            borderRadius: '12px',
            boxShadow: '0 -4px 20px rgba(0,0,0,0.4)',
            padding: '12px',
            maxHeight: '80vh',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 1001,
          }}
        >
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const }}>
              Run Command
            </span>
            <div style={{ display: 'flex', background: '#111', borderRadius: '6px', padding: '2px', gap: '2px' }}>
              {(['kilo', 'claude'] as CliChoice[]).map((c) => (
                <button
                  key={c}
                  onClick={() => handleCliChange(c)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: 600,
                    background: cli === c ? CLI_CONFIG[c].color : 'transparent',
                    color: cli === c ? '#fff' : '#666',
                    transition: 'background 0.15s, color 0.15s',
                  }}
                >
                  {CLI_CONFIG[c].label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: '10px' }}>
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
                  padding: '6px 8px',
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
            rows={8}
            style={{
              width: '100%',
              background: '#111',
              color: '#d4d4d4',
              border: '1px solid #333',
              borderRadius: '4px',
              padding: '8px',
              fontFamily: 'monospace',
              fontSize: '13px',
              resize: 'none',
              boxSizing: 'border-box',
              flexShrink: 0,
            }}
          />
          <div style={{ marginTop: '8px', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            {busy ? (
              <button
                onClick={handleStop}
                style={{
                  padding: '8px 16px',
                  background: '#dc2626',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Stop
              </button>
            ) : (
              <button
                onClick={handleSend}
                disabled={!text.trim()}
                style={{
                  padding: '8px 16px',
                  background: text.trim() ? '#059669' : '#333',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: text.trim() ? 'pointer' : 'not-allowed',
                  fontWeight: 600,
                }}
              >
                Send
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
