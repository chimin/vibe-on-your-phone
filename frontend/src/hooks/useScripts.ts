import { useState, useEffect } from 'react';
import type { Scripts } from '../types';

export function useScripts(projectDir: string) {
  const [scripts, setScripts] = useState<Scripts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectDir) return;
    setScripts(null);
    setError(null);
    fetch(`/_voyp/_api/scripts?projectDir=${encodeURIComponent(projectDir)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load scripts');
        return res.json();
      })
      .then((data) => setScripts(data))
      .catch((err) => setError(err.message));
  }, [projectDir]);

  return { scripts, error };
}
