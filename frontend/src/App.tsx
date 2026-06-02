import { useScripts } from './hooks/useScripts';
import { ScriptList } from './components/ScriptList';

function App() {
  const { scripts, error } = useScripts();

  if (error) return <p>Error: {error}</p>;
  if (!scripts) return <p>Loading...</p>;

  return (
    <div>
      <h1>Scripts</h1>
      <ScriptList scripts={scripts} />
    </div>
  );
}

export default App
