import { useState, useEffect } from 'react';
import type { Scripts } from '../types';

export function useScripts() {
  const [scripts, setScripts] = useState<Scripts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/_sra/_api/scripts')
      .then((res) => res.json())
      .then((data) => setScripts(data))
      .catch((err) => setError(err.message));
  }, []);

  return { scripts, error };
}
