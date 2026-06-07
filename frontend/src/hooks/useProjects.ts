import { useState, useEffect } from 'react';

interface ProjectsResponse {
  projects: string[];
  default: string;
}

export function useProjects() {
  const [projects, setProjects] = useState<string[]>([]);
  const [defaultProject, setDefaultProject] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/_voyp/_api/projects')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load projects');
        return res.json();
      })
      .then((data: ProjectsResponse) => {
        setProjects(data.projects);
        setDefaultProject(data.default);
      })
      .catch((err) => setError(err.message));
  }, []);

  return { projects, defaultProject, error };
}
