import type { Scripts } from '../types';

interface Props {
  scripts: Scripts;
}

export function ScriptList({ scripts }: Props) {
  return (
    <ul>
      {Object.entries(scripts).map(([name, command]) => (
        <li key={name}>
          <strong>{name}</strong>: <code>{command}</code>
        </li>
      ))}
    </ul>
  );
}
