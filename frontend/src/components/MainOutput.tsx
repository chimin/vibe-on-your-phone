import { useEffect, useRef, useState } from 'react';
import type { OutputLine, KiloStatus } from '../types';

const pulseKeyframes = `
@keyframes pulse-dot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
@keyframes pulse-bar {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}
`;

export interface OutputTab {
  id: string;
  label: string;
  running?: boolean;
  reconnecting?: boolean;
}

interface ImageDiff {
  current: string | null;
  old: string | null;
  ext: string;
}

interface Props {
  output: OutputLine[];
  status: KiloStatus;
  tabs: OutputTab[];
  selectedTab: string;
  onSelectTab: (id: string) => void;
  onCloseTab?: (id: string) => void;
  onStop?: () => void;
  diffContent?: string;
  imageDiff?: ImageDiff;
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tiff: 'image/tiff',
  tif: 'image/tiff',
};

function ImageDiffView({ imageDiff }: { imageDiff: ImageDiff }) {
  const [showNew, setShowNew] = useState(true);
  const mime = IMAGE_MIME[imageDiff.ext.toLowerCase()] ?? 'image/png';
  const src = showNew
    ? (imageDiff.current ? `data:${mime};base64,${imageDiff.current}` : null)
    : (imageDiff.old ? `data:${mime};base64,${imageDiff.old}` : null);

  return (
    <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
        <button
          onClick={() => setShowNew(true)}
          style={{
            padding: '6px 20px',
            background: showNew ? '#4f46e5' : '#2a2a2a',
            color: '#fff',
            border: `1px solid ${showNew ? '#4f46e5' : '#444'}`,
            borderRadius: '4px',
            cursor: 'pointer',
            fontWeight: showNew ? 600 : 400,
            fontSize: '13px',
          }}
        >
          New
        </button>
        <button
          onClick={() => setShowNew(false)}
          disabled={!imageDiff.old}
          style={{
            padding: '6px 20px',
            background: !showNew ? '#4f46e5' : '#2a2a2a',
            color: imageDiff.old ? '#fff' : '#555',
            border: `1px solid ${!showNew ? '#4f46e5' : '#444'}`,
            borderRadius: '4px',
            cursor: imageDiff.old ? 'pointer' : 'not-allowed',
            fontWeight: !showNew ? 600 : 400,
            fontSize: '13px',
          }}
        >
          Old
        </button>
      </div>
      {src ? (
        <img
          src={src}
          alt={showNew ? 'New version' : 'Old version'}
          style={{ maxWidth: '100%', maxHeight: 'calc(100% - 60px)', objectFit: 'contain', borderRadius: '4px' }}
        />
      ) : (
        <div style={{ color: '#6b7280', fontSize: '13px' }}>
          {showNew ? 'File not found on disk' : 'No previous version in git'}
        </div>
      )}
    </div>
  );
}

const STATUS_BAR: Record<KiloStatus, { label: string; color: string } | null> = {
  idle: null,
  running: { label: '● Running…', color: '#22c55e' },
  disconnected: { label: '⚠ Backend disconnected — kilo is still running in the background', color: '#f59e0b' },
  reconnecting: { label: '↻ Reconnecting…', color: '#60a5fa' },
};

export function MainOutput({ output, status, tabs, selectedTab, onSelectTab, onCloseTab, onStop, diffContent, imageDiff }: Props) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [output]);

  const selectedTabInfo = tabs.find((t) => t.id === selectedTab);
  const bar = selectedTab === 'main'
    ? STATUS_BAR[status]
    : selectedTabInfo?.reconnecting
      ? { label: '↻ Reconnecting…', color: '#60a5fa' }
      : selectedTabInfo?.running
        ? { label: '● Running…', color: '#22c55e' }
        : null;

  return (
    <>
    <style>{pulseKeyframes}</style>
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 500,
      display: 'flex',
      flexDirection: 'column',
      background: '#111',
    }}>
      {/* Tab bar */}
      <div style={{
        display: 'flex',
        alignItems: 'stretch',
        borderBottom: '1px solid #2a2a2a',
        flexShrink: 0,
        overflowX: 'auto',
      }}>
         {tabs.map((tab) => (
           <div
             key={tab.id}
             style={{
               display: 'flex',
               alignItems: 'center',
               gap: '6px',
               padding: '8px 14px',
               cursor: 'pointer',
               borderBottom: tab.id === selectedTab ? '2px solid #4f46e5' : '2px solid transparent',
               color: tab.id === selectedTab ? '#d4d4d4' : '#666',
               fontSize: '12px',
               fontWeight: 600,
               textTransform: 'uppercase',
               letterSpacing: '0.05em',
               whiteSpace: 'nowrap',
               userSelect: 'none',
               flexShrink: 0,
             }}
             onClick={() => onSelectTab(tab.id)}
           >
             {tab.reconnecting
               ? <span style={{ color: '#60a5fa', fontSize: '11px', animation: 'pulse-dot 1s ease-in-out infinite' }}>↻</span>
               : tab.running && <span style={{ color: '#22c55e', fontSize: '9px', animation: 'pulse-dot 1s ease-in-out infinite' }}>●</span>
             }
             {tab.label}
             {!tab.running && tab.id !== 'main' && onCloseTab && (
               <span
                 style={{ color: '#555', cursor: 'pointer', fontSize: '16px', lineHeight: 1, marginLeft: '2px' }}
                 onClick={(e) => { e.stopPropagation(); onCloseTab(tab.id); }}
               >
                 ×
               </span>
             )}
           </div>
          ))}
      </div>

      {/* Output / Diff / Image */}
      {imageDiff !== undefined ? (
        <ImageDiffView key={selectedTab} imageDiff={imageDiff} />
      ) : diffContent !== undefined ? (
        <pre
          style={{
            flex: 1,
            overflow: 'auto',
            margin: 0,
            padding: '12px 8px',
            background: '#111',
            fontFamily: 'monospace',
            fontSize: '0.8rem',
            textAlign: 'left',
          }}
        >
          {diffContent ? diffContent.split('\n').map((line, i) => {
            const color = line.startsWith('+') && !line.startsWith('+++') ? '#4ade80'
              : line.startsWith('-') && !line.startsWith('---') ? '#f87171'
              : line.startsWith('@@') ? '#60a5fa'
              : '#6b7280';
            return <div key={i} style={{ color, whiteSpace: 'pre' }}>{line}</div>;
          }) : (
            <span style={{ color: '#6b7280' }}>No diff available</span>
          )}
        </pre>
      ) : (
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
          {selectedTab === 'main' && status === 'reconnecting' && output.length === 0 && (
            <span style={{ color: '#60a5fa' }}>Replaying output…</span>
          )}
          {selectedTab === 'main' && status === 'idle' && output.length === 0 && (
            <span style={{ color: '#444' }}>No output yet — tap the button to run a command</span>
          )}
          {output.map((line, i) => {
            if (line.type === 'exit') {
              return (
                <div key={i} style={{ color: line.code === 0 ? '#4ade80' : '#f87171', opacity: 0.7, fontSize: '0.75em', marginTop: '8px' }}>
                  Process exited with code {line.code}
                </div>
              );
            }
            if (line.type === 'meta') {
              const isError = line.code !== undefined && line.code !== 0;
              const isCompleted = line.text?.startsWith('Completed');
              const label = isError
                ? line.text?.replace(/^Completed/, 'Terminated') + ` with error ${line.code}`
                : line.text;
              const color = isError ? '#f87171' : '#6b7280';
              const borderColor = isError ? '#f8717133' : '#2a2a2a';
              const bgColor = isError ? '#f8717108' : '#ffffff04';
              const icon = isError ? '✗' : isCompleted ? '✓' : 'ℹ';
              return (
                <div key={i} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  margin: '10px 0',
                  padding: '6px 10px',
                  background: bgColor,
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                }}>
                  <span style={{ color, fontWeight: 700 }}>{icon}</span>
                  <span style={{ color, fontWeight: 600, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                    {label}
                  </span>
                  <span style={{ flex: 1, borderTop: `1px solid ${borderColor}` }} />
                </div>
              );
            }
            if (line.type === 'command') {
              const isGit = line.variant === 'git';
              return (
                <div key={i} style={{
                  margin: '12px 0 4px',
                  padding: '6px 10px',
                  background: isGit ? '#1a1200' : '#0d2010',
                  borderLeft: `3px solid ${isGit ? '#d97706' : '#059669'}`,
                  borderRadius: '0 4px 4px 0',
                  color: isGit ? '#fbbf24' : '#4ade80',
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
      )}

      {/* Status bar (main output only) */}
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
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          animation: bar.label.includes('Running') ? 'pulse-bar 1.5s ease-in-out infinite' : undefined,
        }}>
          <span>{bar.label}</span>
          {onStop && (
            <button
              onClick={onStop}
              style={{
                marginLeft: 'auto',
                padding: '2px 10px',
                background: '#7f1d1d',
                color: '#fca5a5',
                border: '1px solid #991b1b',
                borderRadius: '4px',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'monospace',
              }}
            >
              Stop
            </button>
          )}
        </div>
      )}
    </div>
    </>
  );
}
