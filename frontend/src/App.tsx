import { useState, useMemo, useCallback, useEffect } from 'react';
import { useProjects } from './hooks/useProjects';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { MessageButton } from './components/MessageButton';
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
  const [toast, setToast] = useState<string | null>(null);
  const projectDir = selectedProject || defaultProject;
  const { scripts } = useScripts(projectDir);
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
      result.push({ id: run.runId, label: run.script, running: run.running, reconnecting: run.reconnecting });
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

  const handleSelectProject = useCallback((val: string) => {
    const label = val ? val.split('/').pop() : defaultProject.split('/').pop();
    // Close all tabs: clear runs, diffs, reset output
    for (const runId of Object.keys(runs)) {
      removeRun(runId);
    }
    setDiffs({});
    setMainOutput([{ type: 'meta', text: `Now project is ${label}` }]);
    setSelectedOutput('main');
    setToast(`Switched to ${label}`);
    setTimeout(() => setToast(null), 2000);
    setSelectedProject(val);
  }, [runs, removeRun, defaultProject]);

  if (projectsError) return <p>Error: {projectsError}</p>;
  if (!projects.length) return <p>Loading...</p>;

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

      <MessageButton
        onOutput={handleMainOutput}
        onReset={handleMainReset}
        onStatusChange={handleMainStatus}
        projectDir={projectDir}
        scripts={scripts ?? null}
        runningScripts={runningScripts}
        onSelectScript={(name) => handleRunScript(name, projectDir)}
        onOpenDiff={handleOpenDiff}
        onCloseDiffs={handleCloseDiffs}
        projects={projects}
        defaultProject={defaultProject}
        selectedProject={selectedProject}
        onSelectProject={handleSelectProject}
      />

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
