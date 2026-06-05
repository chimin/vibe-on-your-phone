import { useEffect, useRef } from 'react';
import type { OutputLine, KiloStatus } from '../types';

interface Props {
  output: OutputLine[];
  status: KiloStatus;
}

const STATUS_BAR: Record<KiloStatus, { label: string; color: string } | null> = {
  idle: null,
  running: { label: '● Running…', color: '#22c55e' },
  disconnected: { label: '⚠ Backend disconnected — kilo is still running in the background', color: '#f59e0b' },
  reconnecting: { label: '↻ Reconnecting…', color: '#60a5fa' },
};

// Height of the fixed button bar at the bottom (56px button + 20px bottom offset + 20px gap)
const BUTTON_BAR_HEIGHT = 96;

export function KiloOutput({ output, status }: Props) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [output]);

  const bar = STATUS_BAR[status];
  const visible = output.length > 0 || status !== 'idle';
  if (!visible) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: BUTTON_BAR_HEIGHT,
      zIndex: 500,
      display: 'flex',
      flexDirection: 'column',
      background: '#111',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '8px 16px',
        borderBottom: '1px solid #2a2a2a',
        flexShrink: 0,
      }}>
        <span style={{ color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Main Output
        </span>
      </div>

      {/* Output */}
      <pre
        ref={ref}
        style={{
          flex: 1,
          overflow: 'auto',
          margin: 0,
          padding: '12px 16px',
          background: '#111',
          color: '#d4d4d4',
          fontFamily: 'monospace',
          fontSize: '0.8rem',
          textAlign: 'left',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {status === 'reconnecting' && output.length === 0 && (
          <span style={{ color: '#60a5fa' }}>Replaying output…</span>
        )}
        {output.map((line, i) => {
          if (line.type === 'meta') {
            return (
              <div key={i} style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                margin: '10px 0',
                fontSize: '0.75rem',
              }}>
                <span style={{ flex: 1, borderTop: '1px solid #2a2a2a' }} />
                <span style={{ color: '#6b7280', fontWeight: 600, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                  {line.text}
                </span>
                <span style={{ flex: 1, borderTop: '1px solid #2a2a2a' }} />
              </div>
            );
          }
          if (line.type === 'command') {
            return (
              <div key={i} style={{
                margin: '12px 0 4px',
                padding: '6px 10px',
                background: '#0d2010',
                borderLeft: '3px solid #059669',
                borderRadius: '0 4px 4px 0',
                color: '#4ade80',
                fontWeight: 700,
                letterSpacing: '0.02em',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}>
                {line.text}
              </div>
            );
          }
          return (
            <div key={i} style={{ color: line.type === 'stderr' ? '#f87171' : undefined }}>
              {line.text}
            </div>
          );
        })}
      </pre>

      {/* Status bar */}
      {bar && (
        <div style={{
          padding: '5px 16px',
          background: `${bar.color}18`,
          borderTop: `1px solid ${bar.color}44`,
          color: bar.color,
          fontSize: '12px',
          fontWeight: 600,
          fontFamily: 'monospace',
          flexShrink: 0,
        }}>
          {bar.label}
        </div>
      )}
    </div>
  );
}
