import { useState, useMemo, useCallback } from 'react';
import { useProjects } from './hooks/useProjects';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { PlayButton } from './components/PlayButton';
import { MessageButton } from './components/MessageButton';
import { GitButton } from './components/GitButton';
import { OutputPanel } from './components/OutputPanel';
import { KiloOutput } from './components/KiloOutput';
import type { OutputLine, KiloStatus } from './types';

function App() {
  const { projects, defaultProject, error: projectsError } = useProjects();
  const [selectedProject, setSelectedProject] = useState('');
  const projectDir = selectedProject || defaultProject;
  const { scripts, error: scriptsError } = useScripts(projectDir);
  const { runs, runScript, stopScript, removeRun } = useScriptRunner();
  const [kiloOutput, setKiloOutput] = useState<OutputLine[]>([]);
  const [kiloStatus, setKiloStatus] = useState<KiloStatus>('idle');

  const runningScripts = useMemo(
    () => new Set(Object.values(runs).filter((r) => r.running).map((r) => r.script)),
    [runs]
  );

  const handleKiloOutput = useCallback((line: OutputLine) => {
    setKiloOutput((prev) => {
      if (prev.length === 0 && line.type !== 'exit') return [line];
      return [...prev, line];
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

  return (
    <div>
      <div style={{ padding: '12px 16px', background: '#1e1e1e', borderBottom: '1px solid #333', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <label style={{ color: '#aaa', fontSize: '13px', fontWeight: 600 }}>Project:</label>
        <select
          value={selectedProject}
          onChange={(e) => setSelectedProject(e.target.value)}
          style={{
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

      <KiloOutput output={kiloOutput} status={kiloStatus} onClose={() => { setKiloOutput([]); setKiloStatus('idle'); }} />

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
          </div>
        </>
      ) : projectDir ? (
        <p>Loading scripts...</p>
      ) : null}
    </div>
  );
}

export default App
