import { useEffect, useRef } from 'react';
import type { OutputLine, KiloStatus } from '../types';

interface Props {
  output: OutputLine[];
  status: KiloStatus;
  onClose: () => void;
}

const STATUS_BAR: Record<KiloStatus, { label: string; color: string } | null> = {
  idle: null,
  running: { label: '● Running…', color: '#22c55e' },
  disconnected: { label: '⚠ Backend disconnected — kilo is still running in the background', color: '#f59e0b' },
  reconnecting: { label: '↻ Reconnecting…', color: '#60a5fa' },
};

export function KiloOutput({ output, status, onClose }: Props) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [output]);

  const bar = STATUS_BAR[status];
  const visible = output.length > 0 || status !== 'idle';
  if (!visible) return null;

  return (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <h3 style={{ margin: 0 }}>Kilo Output</h3>
        {status === 'idle' && (
          <button onClick={onClose}>Close</button>
        )}
      </div>

      {bar && (
        <div style={{
          padding: '6px 12px',
          marginBottom: '4px',
          borderRadius: '4px',
          background: '#111',
          color: bar.color,
          fontSize: '12px',
          fontWeight: 600,
          fontFamily: 'monospace',
          border: `1px solid ${bar.color}33`,
        }}>
          {bar.label}
        </div>
      )}

      <pre
        ref={ref}
        style={{
          background: '#1e1e1e',
          color: '#d4d4d4',
          padding: '1rem',
          borderRadius: '4px',
          maxHeight: '300px',
          overflow: 'auto',
          fontFamily: 'monospace',
          fontSize: '0.75rem',
          textAlign: 'left',
          whiteSpace: 'pre-wrap',
          margin: 0,
        }}
      >
        {status === 'reconnecting' && output.length === 0 && (
          <span style={{ color: '#60a5fa' }}>Replaying output…</span>
        )}
        {output.map((line, i) => (
          <div key={i} style={{ color: line.type === 'stderr' ? '#f44' : undefined }}>
            {line.text}
          </div>
        ))}
      </pre>
    </div>
  );
}
