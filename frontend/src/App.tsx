import { useState, useMemo, useCallback, useEffect } from 'react';
import { useProjects } from './hooks/useProjects';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { PlayButton } from './components/PlayButton';
import { MessageButton } from './components/MessageButton';
import { GitButton } from './components/GitButton';
import { OutputPanel } from './components/OutputPanel';
import { KiloOutput } from './components/KiloOutput';
import type { OutputLine, KiloStatus } from './types';

const KILO_OUTPUT_KEY = 'sra-kilo-output';
const MAX_OUTPUT = 1000;

function loadSavedOutput(): OutputLine[] {
  try {
    const raw = localStorage.getItem(KILO_OUTPUT_KEY);
    return raw ? (JSON.parse(raw) as OutputLine[]) : [];
  } catch {
    return [];
  }
}

function App() {
  const { projects, defaultProject, error: projectsError } = useProjects();
  const [selectedProject, setSelectedProject] = useState('');
  const [projectPopupOpen, setProjectPopupOpen] = useState(false);
  const projectDir = selectedProject || defaultProject;
  const { scripts, error: scriptsError } = useScripts(projectDir);
  const { runs, runScript, stopScript, removeRun } = useScriptRunner();
  const [kiloOutput, setKiloOutput] = useState<OutputLine[]>(loadSavedOutput);
  const [kiloStatus, setKiloStatus] = useState<KiloStatus>('idle');

  // Persist output to localStorage, capped at MAX_OUTPUT items
  useEffect(() => {
    if (kiloOutput.length === 0) {
      localStorage.removeItem(KILO_OUTPUT_KEY);
      return;
    }
    try {
      const capped = kiloOutput.length > MAX_OUTPUT ? kiloOutput.slice(-MAX_OUTPUT) : kiloOutput;
      localStorage.setItem(KILO_OUTPUT_KEY, JSON.stringify(capped));
    } catch {
      localStorage.removeItem(KILO_OUTPUT_KEY);
    }
  }, [kiloOutput]);

  const runningScripts = useMemo(
    () => new Set(Object.values(runs).filter((r) => r.running).map((r) => r.script)),
    [runs]
  );

  const handleKiloOutput = useCallback((line: OutputLine) => {
    setKiloOutput((prev) => {
      const next = prev.length === 0 && line.type !== 'exit' ? [line] : [...prev, line];
      return next.length > MAX_OUTPUT ? next.slice(-MAX_OUTPUT) : next;
    });
  }, []);

  const handleKiloReset = useCallback(() => {
    setKiloOutput([]);
  }, []);

  const handleKiloStatus = useCallback((s: KiloStatus) => {
    setKiloStatus(s);
  }, []);

  if (projectsError) return <p>Error: {projectsError}</p>;
  if (!projects.length) return <p>Loading...</p>;

  const projectLabel = selectedProject
    ? selectedProject.split('/').pop()
    : defaultProject.split('/').pop();

  return (
    <div>
      <KiloOutput output={kiloOutput} status={kiloStatus} />

      {Object.values(runs).map((run) => (
        <div key={run.runId}>
          <h3>{run.script}</h3>
          <OutputPanel
            output={run.output}
            running={run.running}
            onStop={() => stopScript(run.runId)}
          />
          {!run.running && (
            <button onClick={() => removeRun(run.runId)}>Close</button>
          )}
        </div>
      ))}

      {scriptsError ? (
        <p>Error: {scriptsError}</p>
      ) : scripts ? (
        <>
          <div style={{ position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '16px', alignItems: 'center', zIndex: 1000 }}>
            <PlayButton scripts={scripts} running={runningScripts} onSelect={(name) => runScript(name, projectDir)} projectDir={projectDir} />
            <MessageButton
              onOutput={handleKiloOutput}
              onReset={handleKiloReset}
              onStatusChange={handleKiloStatus}
              projectDir={projectDir}
            />
            <GitButton
              projectDir={projectDir}
              onOutput={handleKiloOutput}
              onReset={handleKiloReset}
              onStatusChange={handleKiloStatus}
            />
            <div style={{ position: 'relative' }}>
              {projectPopupOpen && (
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 999 }}
                    onClick={() => setProjectPopupOpen(false)}
                  />
                  <div style={{
                    position: 'absolute',
                    bottom: 'calc(100% + 10px)',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    background: '#1e1e1e',
                    border: '1px solid #444',
                    borderRadius: '8px',
                    padding: '12px',
                    zIndex: 1001,
                    minWidth: '220px',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                  }}>
                    <label style={{ color: '#aaa', fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '8px' }}>Select Project</label>
                    <select
                      value={selectedProject}
                      onChange={(e) => { setSelectedProject(e.target.value); setProjectPopupOpen(false); }}
                      style={{
                        width: '100%',
                        background: '#111',
                        color: '#d4d4d4',
                        border: '1px solid #333',
                        borderRadius: '4px',
                        padding: '6px 10px',
                        fontSize: '13px',
                        fontFamily: 'monospace',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="">{defaultProject} (default)</option>
                      {projects.filter(p => p !== defaultProject).map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <button
                onClick={() => setProjectPopupOpen((v) => !v)}
                title="Select project"
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  border: '1px solid #444',
                  background: projectPopupOpen ? '#333' : '#1e1e1e',
                  color: '#d4d4d4',
                  fontSize: '11px',
                  fontFamily: 'monospace',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  padding: '4px',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '40px' }} title={projectDir}>
                  {projectLabel}
                </span>
              </button>
            </div>
          </div>
        </>
      ) : projectDir ? (
        <p>Loading scripts...</p>
      ) : null}
    </div>
  );
}

export default App
