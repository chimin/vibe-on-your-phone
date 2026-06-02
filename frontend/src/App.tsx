import { useMemo } from 'react';
import { useScripts } from './hooks/useScripts';
import { useScriptRunner } from './hooks/useScriptRunner';
import { ScriptList } from './components/ScriptList';
import { OutputPanel } from './components/OutputPanel';

function App() {
  const { scripts, error } = useScripts();
  const { runs, runScript, stopScript, removeRun } = useScriptRunner();

  const runningScripts = useMemo(
    () => new Set(Object.values(runs).filter((r) => r.running).map((r) => r.script)),
    [runs]
  );

  if (error) return <p>Error: {error}</p>;
  if (!scripts) return <p>Loading...</p>;

  return (
    <div>
      <h1>Scripts</h1>
      <ScriptList scripts={scripts} running={runningScripts} onSelect={runScript} />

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
    </div>
  );
}

export default App
