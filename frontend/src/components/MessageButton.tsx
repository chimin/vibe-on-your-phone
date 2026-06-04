import { useState, useEffect, useRef } from 'react';
import type { OutputLine } from '../types';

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
  onRunningChange: (running: boolean) => void;
  projectDir: string;
}

export function MessageButton({ onOutput, onRunningChange, projectDir }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [open]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSend = async () => {
    if (!text.trim() || running) return;

    const commandText = text;
    setOpen(false);
    setText('');
    setRunning(true);
    onRunningChange(true);
    onOutput({ type: 'stdout', text: `> ${commandText}\n` });
    const startTime = Date.now();

    try {
      const res = await fetch('/_sra/_api/kilo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: commandText, projectDir }),
      });

      if (!res.ok) {
        const err = await res.json();
        onOutput({ type: 'stderr', text: err.error });
        setRunning(false);
        onRunningChange(false);
        return;
      }

      const { runId } = await res.json();
      const controller = new AbortController();
      abortRef.current = controller;

      const outputRes = await fetch(`/_sra/_api/scripts/output/${runId}`, {
        signal: controller.signal,
      });

      if (!outputRes.ok) {
        const errText = await outputRes.text();
        onOutput({ type: 'stderr', text: `Output error: ${errText}` });
        setRunning(false);
        onRunningChange(false);
        return;
      }

      if (!outputRes.body) {
        onOutput({ type: 'stderr', text: 'No output stream available' });
        setRunning(false);
        onRunningChange(false);
        return;
      }

      const reader = outputRes.body.getReader();
      const decoder = new TextDecoder();

      function read(): Promise<void> {
        return reader.read().then(({ done, value }) => {
          if (done) {
            onOutput({ type: 'stdout', text: `\nCompleted in ${formatDuration(Date.now() - startTime)}\n` });
            setRunning(false);
            onRunningChange(false);
            onOutput({ type: 'exit', code: 0 });
            return;
          }
          const chunk = decoder.decode(value);
          const lines = chunk.split('\n\n').filter(Boolean);
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = JSON.parse(line.slice(6)) as OutputLine;
              onOutput(data);
              if (data.type === 'exit') {
                onOutput({ type: 'stdout', text: `\nCompleted in ${formatDuration(Date.now() - startTime)}\n` });
                setRunning(false);
                onRunningChange(false);
                return;
              }
            }
          }
          return read();
        });
      }

      await read();
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onOutput({ type: 'stderr', text: (err as Error).message });
      }
      setRunning(false);
      onRunningChange(false);
    }
  };

  const handleStop = async () => {
    abortRef.current?.abort();
    setRunning(false);
    onRunningChange(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div ref={ref} style={{ position: 'fixed', bottom: '20px', right: '20px', zIndex: 1000 }}>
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

      {open && (
        <div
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
            maxHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ marginBottom: '8px', color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const }}>
            Run Command
          </div>
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Enter command... (Ctrl+Enter to send)"
            disabled={running}
            rows={4}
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
            {running ? (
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
        </div>
      )}
    </div>
  );
}
