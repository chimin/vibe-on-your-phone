import { useEffect, useRef } from 'react';
import type { OutputLine } from '../types';

interface Props {
  output: OutputLine[];
  running: boolean;
  onStop: () => void;
}

export function OutputPanel({ output, running, onStop }: Props) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [output]);

  return (
    <div>
      {running && (
        <button onClick={onStop}>Stop</button>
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
