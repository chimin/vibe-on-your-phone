import type { Scripts } from '../types';

interface Props {
  scripts: Scripts;
  running: Set<string>;
  onSelect: (name: string) => void;
}

export function ScriptList({ scripts, running, onSelect }: Props) {
  return (
    <ul>
      {Object.entries(scripts).map(([name, command]) => (
        <li key={name}>
          <button onClick={() => onSelect(name)} disabled={running.has(name)}>
            <strong>{name}</strong>: <code>{command}</code>
            {running.has(name) && ' (running)'}
          </button>
        </li>
      ))}
    </ul>
  );
}
