import { useState, useCallback } from 'react';

interface ChangedFile {
  status: string;
  file: string;
}

export function useGitChanged(projectDir: string) {
  const [files, setFiles] = useState<ChangedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchChanged = useCallback(async () => {
    if (!projectDir) return;
    setLoading(true);
    try {
      const res = await fetch(`/_voyp/_api/git/changed?projectDir=${encodeURIComponent(projectDir)}`);
      if (!res.ok) throw new Error('Failed to fetch changed files');
      const data = await res.json();
      setFiles(data.files);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [projectDir]);

  return { files, error, loading, fetchChanged };
}
