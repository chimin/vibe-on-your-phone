import { useState, useCallback, useRef } from 'react';
import type { RunInfo, OutputLine } from '../types';

function formatDuration(ms: number): string {
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)} sec`;
  const mins = Math.floor(secs / 60);
  const remainSecs = Math.round(secs % 60);
  if (mins < 60) return remainSecs > 0 ? `${mins} min ${remainSecs} sec` : `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remainMins = mins % 60;
  return remainMins > 0 ? `${hrs} hr ${remainMins} min` : `${hrs} hr`;
}

export function useScriptRunner() {
  const [runs, setRuns] = useState<Record<string, RunInfo>>({});
  const abortRefs = useRef<Record<string, AbortController>>({});
  const retryTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const startTimes = useRef<Record<string, number>>({});

  // Defined via ref so the retry closure always calls the latest version.
  const streamRef = useRef<(runId: string, isReconnect: boolean) => void>(null!);

  streamRef.current = (runId: string, isReconnect: boolean) => {
    const controller = new AbortController();
    abortRefs.current[runId] = controller;

    if (isReconnect) {
      setRuns((prev) => {
        if (!prev[runId]) return prev;
        return { ...prev, [runId]: { ...prev[runId], output: [], reconnecting: false, running: true } };
      });
    }

    fetch(`/_voyp/_api/scripts/output/${runId}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok || !res.body) throw new Error('stream unavailable');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();

        const finish = (exitCode?: number) => {
          const elapsed = Date.now() - (startTimes.current[runId] ?? Date.now());
          const meta: OutputLine = { type: 'meta', text: `Completed in ${formatDuration(elapsed)}`, code: exitCode ?? 0 };
          setRuns((prev) => {
            if (!prev[runId]) return prev;
            return { ...prev, [runId]: { ...prev[runId], output: [...prev[runId].output, meta], running: false, reconnecting: false } };
          });
        };

        const read = (): Promise<void> =>
          reader.read().then(({ done, value }) => {
            if (done) {
              finish();
              return;
            }
            const chunk = decoder.decode(value);
            for (const part of chunk.split('\n\n').filter(Boolean)) {
              if (!part.startsWith('data: ')) continue;
              const data = JSON.parse(part.slice(6)) as OutputLine;
              if (data.type === 'exit') {
                setRuns((prev) => {
                  if (!prev[runId]) return prev;
                  return { ...prev, [runId]: { ...prev[runId], output: [...prev[runId].output, data], reconnecting: false } };
                });
                finish(data.code);
                return;
              }
              setRuns((prev) => {
                if (!prev[runId]) return prev;
                return {
                  ...prev,
                  [runId]: {
                    ...prev[runId],
                    output: [...prev[runId].output, data],
                    reconnecting: false,
                  },
                };
              });
            }
            return read();
          });

        return read();
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setRuns((prev) => {
          if (!prev[runId]) return prev;
          return { ...prev, [runId]: { ...prev[runId], reconnecting: true, running: true } };
        });
        retryTimers.current[runId] = setTimeout(() => {
          delete retryTimers.current[runId];
          streamRef.current(runId, true);
        }, 3000);
      });
  };

  const runScript = useCallback(async (script: string, projectDir: string): Promise<string> => {
    const tempId = `pending-${Date.now()}`;
    setRuns((prev) => ({
      ...prev,
      [tempId]: { runId: tempId, script, output: [], running: true },
    }));

    let runId!: string;
    try {
      const res = await fetch('/_voyp/_api/scripts/run', {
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

    startTimes.current[runId] = Date.now();
    setRuns((prev) => {
      const next = { ...prev };
      delete next[tempId];
      return { ...next, [runId]: { runId, script, output: [], running: true } };
    });

    streamRef.current(runId, false);
    return runId;
  }, []);

  const stopScript = useCallback(async (runId: string) => {
    if (retryTimers.current[runId]) {
      clearTimeout(retryTimers.current[runId]);
      delete retryTimers.current[runId];
    }
    abortRefs.current[runId]?.abort();
    delete abortRefs.current[runId];
    setRuns((prev) => {
      if (!prev[runId]) return prev;
      return { ...prev, [runId]: { ...prev[runId], running: false, reconnecting: false } };
    });
    await fetch(`/_voyp/_api/scripts/stop/${runId}`, { method: 'POST' });
  }, []);

  const removeRun = useCallback((runId: string) => {
    if (retryTimers.current[runId]) {
      clearTimeout(retryTimers.current[runId]);
      delete retryTimers.current[runId];
    }
    abortRefs.current[runId]?.abort();
    delete abortRefs.current[runId];
    setRuns((prev) => {
      const next = { ...prev };
      delete next[runId];
      return next;
    });
  }, []);

  return { runs, runScript, stopScript, removeRun };
}
