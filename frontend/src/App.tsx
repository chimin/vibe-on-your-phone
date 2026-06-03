import { useState, useMemo, useCallback } from 'react';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { PlayButton } from './components/PlayButton';
import { MessageButton } from './components/MessageButton';
import { OutputPanel } from './components/OutputPanel';
import { KiloOutput } from './components/KiloOutput';
import type { OutputLine } from './types';

function App() {
  const { scripts, error } = useScripts();
  const { runs, runScript, stopScript, removeRun } = useScriptRunner();
  const [kiloOutput, setKiloOutput] = useState<OutputLine[]>([]);
  const [kiloRunning, setKiloRunning] = useState(false);

  const runningScripts = useMemo(
    () => new Set(Object.values(runs).filter((r) => r.running).map((r) => r.script)),
    [runs]
  );

  const handleKiloOutput = useCallback((line: OutputLine) => {
    setKiloOutput((prev) => [...prev, line]);
  }, []);

  const handleKiloRunningChange = useCallback((running: boolean) => {
    setKiloRunning(running);
  }, []);

  if (error) return <p>Error: {error}</p>;
  if (!scripts) return <p>Loading...</p>;

  return (
    <div>
      <KiloOutput output={kiloOutput} running={kiloRunning} onClose={() => setKiloOutput([])} />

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

      <PlayButton scripts={scripts} running={runningScripts} onSelect={runScript} />
      <MessageButton onOutput={handleKiloOutput} onRunningChange={handleKiloRunningChange} />
    </div>
  );
}

export default App
