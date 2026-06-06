import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Scripts } from '../types';

interface Props {
  scripts: Scripts;
  running: Set<string>;
  onSelect: (name: string, projectDir: string) => void;
  projectDir: string;
}

export function PlayButton({ scripts, running, onSelect, projectDir }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        ref.current && !ref.current.contains(target) &&
        popupRef.current && !popupRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: '#4f46e5',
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
          <path d="M8 5v14l11-7z" />
        </svg>
      </button>

      {open && createPortal(
        <div
          ref={popupRef}
          style={{
            position: 'fixed',
            bottom: '84px',
            left: 0,
            right: 0,
            background: '#1e1e1e',
            borderRadius: '12px',
            boxShadow: '0 -4px 20px rgba(0,0,0,0.4)',
            padding: '16px',
            maxHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 1001,
          }}
        >
          <div style={{ marginBottom: '8px', color: '#aaa', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase' as const }}>
            Run Script
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, overflow: 'auto' }}>
            {Object.keys(scripts).map((name) => (
              <li key={name}>
                <button
                  onClick={() => {
                    onSelect(name, projectDir);
                    setOpen(false);
                  }}
                  disabled={running.has(name)}
                  style={{
                    display: 'block',
                    width: '100%',
                    padding: '10px 16px',
                    background: 'none',
                    border: 'none',
                    color: running.has(name) ? '#666' : '#d4d4d4',
                    textAlign: 'left' as const,
                    cursor: running.has(name) ? 'not-allowed' : 'pointer',
                    fontSize: '14px',
                  }}
                >
                  {name}
                  {running.has(name) && ' (running)'}
                </button>
              </li>
            ))}
          </ul>
        </div>,
        document.body
      )}
    </div>
  );
}
