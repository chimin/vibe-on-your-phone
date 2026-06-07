import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useGitChanged } from '../hooks/useGitChanged';
import type { OutputLine, KiloStatus } from '../types';

interface Props {
  projectDir: string;
  onOutput: (line: OutputLine) => void;
  onStatusChange: (status: KiloStatus) => void;
  onOpenDiff: (file: string, diff: string, imageData?: { current: string | null; old: string | null }) => void;
  onCloseDiffs: () => void;
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|bmp|ico|tiff?)$/i;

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

const statusColor = (status: string) => {
  if (status.includes('M')) return '#f59e0b';
  if (status.includes('A')) return '#22c55e';
  if (status.includes('D')) return '#ef4444';
  if (status.includes('?')) return '#6b7280';
  return '#d4d4d4';
};

export function GitButton({ projectDir, onOutput, onStatusChange, onOpenDiff, onCloseDiffs }: Props) {
  const [open, setOpen] = useState(false);
  const { files, error, loading, fetchChanged } = useGitChanged(projectDir);
  const [commitMessage, setCommitMessage] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const fetchChangedRef = useRef(fetchChanged);
  fetchChangedRef.current = fetchChanged;

  useEffect(() => {
    if (open) {
      fetchChangedRef.current();
    }
  }, [open]);

  const handleFileClick = async (file: string) => {
    setOpen(false);
    try {
      if (IMAGE_EXTENSIONS.test(file)) {
        const res = await fetch(`/_voyp/_api/git/image-diff?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(file)}`);
        if (res.ok) {
          const data = await res.json() as { current: string | null; old: string | null };
          onOpenDiff(file, '', { current: data.current, old: data.old });
        }
      } else {
        const res = await fetch(`/_voyp/_api/git/diff?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(file)}`);
        if (res.ok) {
          const data = await res.json() as { diff: string };
          onOpenDiff(file, data.diff);
        }
      }
    } catch {}
  };

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        ref.current && !ref.current.contains(e.target as Node) &&
        popupRef.current && !popupRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
      const res = await fetch('/_voyp/_api/git/commit', {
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
          <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zM8 15h8v2H8v-2zm0-4h8v2H8v-2z" />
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
            maxHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 1001,
          }}
        >
          <div style={{ marginBottom: '8px', color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
            <span>Changed Files</span>
            <button onClick={fetchChanged} style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', fontSize: '12px' }}>Refresh</button>
          </div>
          {loading && <div style={{ padding: '16px', color: '#aaa' }}>Loading...</div>}
          {error && <div style={{ padding: '16px', color: '#f44' }}>{error}</div>}
          {!loading && !error && files.length === 0 && (
            <div style={{ padding: '16px', color: '#aaa' }}>No changed files</div>
          )}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, overflow: 'auto' }}>
            {files.map((f, i) => (
              <li
                key={i}
                onClick={() => handleFileClick(f.file)}
                style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #222', cursor: 'pointer' }}
              >
                <span style={{ color: statusColor(f.status), fontFamily: 'monospace', fontSize: '12px', minWidth: '20px', textAlign: 'center' }}>{f.status}</span>
                <span style={{ color: '#d4d4d4', fontSize: '13px', fontFamily: 'monospace' }}>{f.file}</span>
              </li>
            ))}
          </ul>
          {files.length > 0 && <div style={{ marginTop: '12px', borderTop: '1px solid #333', paddingTop: '12px', flexShrink: 0 }}>
            <div style={{ color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const, marginBottom: '8px' }}>Commit</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCommit(); }}
                placeholder="Commit message..."
                style={{
                  flex: 1,
                  background: '#111',
                  color: '#d4d4d4',
                  border: '1px solid #333',
                  borderRadius: '4px',
                  padding: '8px',
                  fontFamily: 'monospace',
                  fontSize: '13px',
                }}
              />
              <button
                onClick={handleCommit}
                disabled={!commitMessage.trim()}
                style={{
                  padding: '8px 16px',
                  background: commitMessage.trim() ? '#d97706' : '#333',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: commitMessage.trim() ? 'pointer' : 'not-allowed',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                Commit
              </button>
            </div>
          </div>}
        </div>,
        document.body
      )}
    </div>
  );
}
