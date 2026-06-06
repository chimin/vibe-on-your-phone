import { useState, useMemo, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useProjects } from './hooks/useProjects';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { PlayButton } from './components/PlayButton';
import { MessageButton } from './components/MessageButton';
import { GitButton } from './components/GitButton';
import { MainOutput } from './components/MainOutput';
import type { OutputLine, KiloStatus } from './types';
import type { OutputTab } from './components/MainOutput';

const MAIN_OUTPUT_KEY = 'sra-main-output';
const MAX_OUTPUT = 1000;

function loadSavedOutput(): OutputLine[] {
  try {
    const raw = localStorage.getItem(MAIN_OUTPUT_KEY) ?? localStorage.getItem('sra-kilo-output');
    return raw ? (JSON.parse(raw) as OutputLine[]) : [];
  } catch {
    return [];
  }
}

function App() {
  const { projects, defaultProject, error: projectsError } = useProjects();
  const [selectedProject, setSelectedProject] = useState('');
  const [projectPopupOpen, setProjectPopupOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const projectDir = selectedProject || defaultProject;
  const { scripts, error: scriptsError } = useScripts(projectDir);
  const { runs, runScript, stopScript, removeRun } = useScriptRunner();
  const [mainOutput, setMainOutput] = useState<OutputLine[]>(loadSavedOutput);
  const [mainStatus, setMainStatus] = useState<KiloStatus>('idle');
  const [selectedOutput, setSelectedOutput] = useState<string>('main');
  const [diffs, setDiffs] = useState<Record<string, { file: string; diff: string; isImage?: boolean; imageNew?: string | null; imageOld?: string | null }>>({});

  useEffect(() => {
    if (mainOutput.length === 0) {
      localStorage.removeItem(MAIN_OUTPUT_KEY);
      return;
    }
    try {
      const capped = mainOutput.length > MAX_OUTPUT ? mainOutput.slice(-MAX_OUTPUT) : mainOutput;
      localStorage.setItem(MAIN_OUTPUT_KEY, JSON.stringify(capped));
    } catch {
      localStorage.removeItem(MAIN_OUTPUT_KEY);
    }
  }, [mainOutput]);

  const runningScripts = useMemo(
    () => new Set(Object.values(runs).filter((r) => r.running).map((r) => r.script)),
    [runs]
  );

  const handleMainOutput = useCallback((line: OutputLine) => {
    setMainOutput((prev) => {
      const next = prev.length === 0 && line.type !== 'exit' ? [line] : [...prev, line];
      return next.length > MAX_OUTPUT ? next.slice(-MAX_OUTPUT) : next;
    });
  }, []);

  const handleMainReset = useCallback(() => {
    setMainOutput([]);
    setSelectedOutput('main');
  }, []);

  const handleMainStatus = useCallback((s: KiloStatus) => {
    setMainStatus(s);
    if (s === 'running') setSelectedOutput('main');
  }, []);

  const handleRunScript = useCallback(async (name: string, dir: string) => {
    const runId = await runScript(name, dir);
    setSelectedOutput(runId);
  }, [runScript]);

  const handleRemoveRun = useCallback((runId: string) => {
    removeRun(runId);
    setSelectedOutput((prev) => (prev === runId ? 'main' : prev));
  }, [removeRun]);

  const handleOpenDiff = useCallback((file: string, diff: string, imageData?: { current: string | null; old: string | null }) => {
    const tabId = `diff:${file}`;
    setDiffs((prev) => ({ ...prev, [tabId]: { file, diff, isImage: !!imageData, imageNew: imageData?.current, imageOld: imageData?.old } }));
    setSelectedOutput(tabId);
  }, []);

  const handleCloseDiffs = useCallback(() => {
    setDiffs({});
    setSelectedOutput((prev) => (prev.startsWith('diff:') ? 'main' : prev));
  }, []);

  const handleCloseTab = useCallback((tabId: string) => {
    if (tabId.startsWith('diff:')) {
      setDiffs((prev) => {
        const next = { ...prev };
        delete next[tabId];
        return next;
      });
      setSelectedOutput((prev) => (prev === tabId ? 'main' : prev));
    } else {
      handleRemoveRun(tabId);
    }
  }, [handleRemoveRun]);

  const tabs = useMemo((): OutputTab[] => {
    const result: OutputTab[] = [];
    if (mainOutput.length > 0 || mainStatus !== 'idle') {
      result.push({ id: 'main', label: 'Main Output', running: mainStatus === 'running' });
    }
    for (const run of Object.values(runs)) {
      result.push({ id: run.runId, label: run.script, running: run.running });
    }
    for (const [tabId, { file }] of Object.entries(diffs)) {
      result.push({ id: tabId, label: file.split('/').pop() ?? file, running: false });
    }
    return result;
  }, [mainOutput, mainStatus, runs, diffs]);

  const currentDiffEntry = diffs[selectedOutput];
  const currentDiff = currentDiffEntry?.isImage ? undefined : currentDiffEntry?.diff;
  const currentImageDiff = currentDiffEntry?.isImage
    ? { current: currentDiffEntry.imageNew ?? null, old: currentDiffEntry.imageOld ?? null, ext: currentDiffEntry.file.split('.').pop() ?? '' }
    : undefined;

  // If the selected tab no longer exists, fall back to first available
  useEffect(() => {
    if (tabs.length > 0 && !tabs.find((t) => t.id === selectedOutput)) {
      setSelectedOutput(tabs[0].id);
    }
  }, [tabs, selectedOutput]);

  const currentOutput = useMemo(() => {
    if (selectedOutput === 'main') return mainOutput;
    return runs[selectedOutput]?.output ?? [];
  }, [selectedOutput, mainOutput, runs]);

  const handleStop = useMemo(() => {
    if (selectedOutput === 'main') return undefined;
    if (!runs[selectedOutput]?.running) return undefined;
    return () => stopScript(selectedOutput);
  }, [selectedOutput, runs, stopScript]);

  if (projectsError) return <p>Error: {projectsError}</p>;
  if (!projects.length) return <p>Loading...</p>;

  const projectLabel = selectedProject
    ? selectedProject.split('/').pop()
    : defaultProject.split('/').pop();

  return (
    <div>
      <MainOutput
        output={currentOutput}
        status={mainStatus}
        tabs={tabs}
        selectedTab={selectedOutput}
        onSelectTab={setSelectedOutput}
        onCloseTab={handleCloseTab}
        onStop={handleStop}
        diffContent={currentDiff}
        imageDiff={currentImageDiff}
      />

      {scriptsError ? (
        <p>Error: {scriptsError}</p>
      ) : scripts ? (
        <>
          <div style={{ position: 'fixed', bottom: '6px', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: '8px', alignItems: 'center', zIndex: 1000 }}>
            <PlayButton scripts={scripts} running={runningScripts} onSelect={(name) => handleRunScript(name, projectDir)} projectDir={projectDir} />
            <MessageButton
              onOutput={handleMainOutput}
              onReset={handleMainReset}
              onStatusChange={handleMainStatus}
              projectDir={projectDir}
            />
            <GitButton
              projectDir={projectDir}
              onOutput={handleMainOutput}
              onStatusChange={handleMainStatus}
              onOpenDiff={handleOpenDiff}
              onCloseDiffs={handleCloseDiffs}
            />
            <div style={{ position: 'relative' }}>
              {projectPopupOpen && createPortal(
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 999 }}
                    onClick={() => setProjectPopupOpen(false)}
                  />
                  <div style={{
                    position: 'fixed',
                    bottom: '48px',
                    left: 0,
                    right: 0,
                    background: '#1e1e1e',
                    borderRadius: '12px',
                    boxShadow: '0 -4px 20px rgba(0,0,0,0.4)',
                    padding: '16px',
                    zIndex: 1001,
                    maxHeight: '60vh',
                    overflow: 'auto',
                  }}>
                    <label style={{ color: '#aaa', fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '8px', textTransform: 'uppercase' as const }}>Select Project</label>
                    <select
                      value={selectedProject}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedProject(val);
                        setProjectPopupOpen(false);
                        const label = val ? val.split('/').pop() : defaultProject.split('/').pop();
                        setToast(`Switched to ${label}`);
                        setTimeout(() => setToast(null), 2000);
                      }}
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
                </>,
                document.body
              )}
              <button
                onClick={() => setProjectPopupOpen((v) => !v)}
                title={projectDir}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  border: 'none',
                  background: '#4f46e5',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z" />
                </svg>
              </button>
            </div>
          </div>
        </>
      ) : projectDir ? (
        <p>Loading scripts...</p>
      ) : null}

      {toast && (
        <div style={{
          position: 'fixed',
          bottom: '46px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: '#4f46e5',
          color: '#fff',
          padding: '8px 16px',
          borderRadius: '8px',
          fontSize: '13px',
          fontWeight: 600,
          zIndex: 2000,
          boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
        }}>
          {toast}
        </div>
      )}
    </div>
  );
}

export default App
