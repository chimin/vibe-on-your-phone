import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { OutputLine, KiloStatus } from '../types';

const STORAGE_KEY = 'kilo-run-id';
const CLI_STORAGE_KEY = 'sra-cli-choice';

type CliChoice = 'kilo' | 'claude';

const CLI_CONFIG: Record<CliChoice, { label: string; color: string }> = {
  kilo:   { label: 'kilo',   color: '#d97706' },
  claude: { label: 'claude', color: '#7c3aed' },
};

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
  const abortRef = useRef<AbortController | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTimeRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const handleCliChange = useCallback((choice: CliChoice) => {
    setCli(choice);
    localStorage.setItem(CLI_STORAGE_KEY, choice);
  }, []);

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
            onOutput({ type: 'stdout', text: `\nCompleted in ${formatDuration(elapsed)}\n` });
            setAndReportStatus('idle');
            activeRunIdRef.current = null;
            localStorage.removeItem(STORAGE_KEY);
            return;
          }
          const chunk = decoder.decode(value);
          for (const part of chunk.split('\n\n').filter(Boolean)) {
            if (!part.startsWith('data: ')) continue;
            const data = JSON.parse(part.slice(6)) as OutputLine;
            onOutput(data);
            if (data.type === 'exit') {
              const elapsed = Date.now() - startTimeRef.current;
              onOutput({ type: 'stdout', text: `\nCompleted in ${formatDuration(elapsed)}\n` });
              setAndReportStatus('idle');
              activeRunIdRef.current = null;
              localStorage.removeItem(STORAGE_KEY);
              return;
            }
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

  const scheduleRetry = useCallback((runId: string, delayMs = 3000) => {
    if (retryRef.current) clearTimeout(retryRef.current);
    retryRef.current = setTimeout(() => {
      if (activeRunIdRef.current === runId) {
        connectToRun(runId, true);
      }
    }, delayMs);
  }, [connectToRun]);

  // On mount, check localStorage for an in-progress run
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    activeRunIdRef.current = saved;
    startTimeRef.current = Date.now(); // approximate — real start time unknown after reload
    connectToRun(saved, false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => textareaRef.current?.focus(), 50);
  }, [open]);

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
    onReset();
    onOutput({ type: 'stdout', text: `[${cli}] > ${commandText}\n` });
    startTimeRef.current = Date.now();

    try {
      const res = await fetch('/_sra/_api/kilo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: commandText, projectDir, cli }),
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
    if (retryRef.current) clearTimeout(retryRef.current);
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
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: '#059669',
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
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
            bottom: 0,
            left: 0,
            right: 0,
            background: '#1e1e1e',
            borderTopLeftRadius: '12px',
            borderTopRightRadius: '12px',
            boxShadow: '0 -4px 20px rgba(0,0,0,0.4)',
            padding: '16px',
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
