import { useState, useCallback, useRef } from 'react';
import type { RunInfo, OutputLine } from '../types';

export function useScriptRunner() {
  const [runs, setRuns] = useState<Record<string, RunInfo>>({});
  const abortRefs = useRef<Record<string, AbortController>>({});

  const runScript = useCallback(async (script: string, projectDir: string): Promise<string> => {
    const tempId = `pending-${Date.now()}`;
    setRuns((prev) => ({
      ...prev,
      [tempId]: { runId: tempId, script, output: [], running: true },
    }));

    let runId!: string;
    try {
      const res = await fetch('/_sra/_api/scripts/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ script, projectDir }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error);
      }

      ({ runId } = await res.json());
    } catch (err) {
      setRuns((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
      throw err;
    }

    setRuns((prev) => {
      const next = { ...prev };
      delete next[tempId];
      return { ...next, [runId]: { runId, script, output: [], running: true } };
    });

    const controller = new AbortController();
    abortRefs.current[runId] = controller;

    fetch(`/_sra/_api/scripts/output/${runId}`, { signal: controller.signal })
      .then((res) => {
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();

        function read(): Promise<void> {
          return reader.read().then(({ done, value }) => {
            if (done) {
              setRuns((prev) => ({
                ...prev,
                [runId]: { ...prev[runId], running: false },
              }));
              return;
            }
            const chunk = decoder.decode(value);
            const lines = chunk.split('\n\n').filter(Boolean);
            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const data = JSON.parse(line.slice(6)) as OutputLine;
                setRuns((prev) => ({
                  ...prev,
                  [runId]: {
                    ...prev[runId],
                    output: [...prev[runId].output, data],
                    running: data.type !== 'exit',
                  },
                }));
                if (data.type === 'exit') return;
              }
            }
            return read();
          });
        }
        return read();
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setRuns((prev) => ({
            ...prev,
            [runId]: {
              ...prev[runId],
              output: [...prev[runId].output, { type: 'stderr', text: err.message }],
              running: false,
            },
          }));
        }
      });

    return runId;
  }, []);

  const stopScript = useCallback(async (runId: string) => {
    abortRefs.current[runId]?.abort();
    delete abortRefs.current[runId];

    await fetch(`/_sra/_api/scripts/stop/${runId}`, { method: 'POST' });
  }, []);

  const removeRun = useCallback((runId: string) => {
    setRuns((prev) => {
      const next = { ...prev };
      delete next[runId];
      return next;
    });
  }, []);

  return { runs, runScript, stopScript, removeRun };
}
