import { useEffect, useRef } from 'react';
import type { OutputLine } from '../types';

interface Props {
  output: OutputLine[];
  running: boolean;
  onClose: () => void;
}

export function KiloOutput({ output, running, onClose }: Props) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [output]);

  if (output.length === 0 && !running) return null;

  return (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <h3 style={{ margin: 0 }}>Kilo Output</h3>
        {!running && (
          <button onClick={onClose}>Close</button>
        )}
      </div>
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
        }}
      >
        {output.map((line, i) => (
          <div key={i} style={{ color: line.type === 'stderr' ? '#f44' : undefined }}>
            {line.text}
          </div>
        ))}
      </pre>
    </div>
  );
}
