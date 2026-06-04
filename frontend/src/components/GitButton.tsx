import { useState, useEffect, useRef } from 'react';
import { useGitChanged } from '../hooks/useGitChanged';

interface Props {
  projectDir: string;
}

const statusColor = (status: string) => {
  if (status.includes('M')) return '#f59e0b';
  if (status.includes('A')) return '#22c55e';
  if (status.includes('D')) return '#ef4444';
  if (status.includes('?')) return '#6b7280';
  return '#d4d4d4';
};

export function GitButton({ projectDir }: Props) {
  const [open, setOpen] = useState(false);
  const { files, error, loading, fetchChanged } = useGitChanged(projectDir);
  const ref = useRef<HTMLDivElement>(null);

  const fetchChangedRef = useRef(fetchChanged);
  fetchChangedRef.current = fetchChanged;

  useEffect(() => {
    if (open) {
      fetchChangedRef.current();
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

  return (
    <div ref={ref} style={{ position: 'fixed', bottom: '20px', left: '90px', zIndex: 900 }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: '#d97706',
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
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" />
        </svg>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            bottom: '64px',
            left: 0,
            background: '#1e1e1e',
            borderRadius: '8px',
            boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
            minWidth: '280px',
            maxHeight: '400px',
            overflow: 'auto',
          }}
        >
          <div style={{ padding: '12px 16px', borderBottom: '1px solid #333', color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Changed Files</span>
            <button onClick={fetchChanged} style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', fontSize: '12px' }}>Refresh</button>
          </div>
          {loading && <div style={{ padding: '16px', color: '#aaa' }}>Loading...</div>}
          {error && <div style={{ padding: '16px', color: '#f44' }}>{error}</div>}
          {!loading && !error && files.length === 0 && (
            <div style={{ padding: '16px', color: '#aaa' }}>No changed files</div>
          )}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {files.map((f, i) => (
              <li key={i} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #222' }}>
                <span style={{ color: statusColor(f.status), fontFamily: 'monospace', fontSize: '12px', minWidth: '20px', textAlign: 'center' }}>{f.status}</span>
                <span style={{ color: '#d4d4d4', fontSize: '13px', fontFamily: 'monospace' }}>{f.file}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
