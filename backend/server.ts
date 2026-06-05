import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { execSync, exec } from 'child_process';
import { startProcess, stopProcess, releaseCommand, stopProcessByRunId, getProcessByRunId, listProcesses, killAllProcesses } from './processManager';
import { startKilo, loadKiloState, getKiloRun, listKiloRuns, streamKiloOutput } from './kiloManager';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 9901;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:9902';
const BASE_DIR = '/home/chimin/works';
const DEFAULT_PROJECT = 'shell-runner-app';

function getProjectDir(projectDir: string): string {
  return path.join(BASE_DIR, projectDir);
}

function validateProject(projectDir: string): boolean {
  const fullPath = getProjectDir(projectDir);
  return fs.existsSync(path.join(fullPath, 'package.json'));
}

app.use(cors());
app.use(express.json());

app.get('/_sra/_api/projects', (_req, res) => {
  try {
    const projects = fs.readdirSync(BASE_DIR).filter((name) => {
      return fs.statSync(path.join(BASE_DIR, name)).isDirectory() &&
        fs.existsSync(path.join(BASE_DIR, name, 'package.json'));
    });
    res.json({ projects, default: DEFAULT_PROJECT });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/_sra/_api/scripts', (req, res) => {
  const projectDir = (req.query.projectDir as string) || DEFAULT_PROJECT;
  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(getProjectDir(projectDir), 'package.json'), 'utf-8'));
  res.json(pkg.scripts);
});

app.post('/_sra/_api/scripts/run', (req, res) => {
  const { script, projectDir = DEFAULT_PROJECT } = req.body as { script: string; projectDir?: string };

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(getProjectDir(projectDir), 'package.json'), 'utf-8'));
  const scripts = pkg.scripts as Record<string, string>;

  if (!scripts[script]) {
    res.status(404).json({ error: 'Script not found' });
    return;
  }

  try {
    const runId = startProcess(script, `npm run ${script}`, getProjectDir(projectDir));
    res.json({ runId, script });
  } catch (err) {
    res.status(409).json({ error: (err as Error).message });
  }
});

app.get('/_sra/_api/scripts/output/:runId', (req, res) => {
  const { runId } = req.params;
  const entry = getProcessByRunId(runId);

  if (!entry) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'stderr', text: 'Process not found or already completed' })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'exit', code: 1 })}\n\n`);
    res.end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  for (const event of entry.outputBuffer) {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  if (entry.finished) {
    releaseCommand(runId);
    res.end();
    return;
  }

  const onOutput = (data: { type: string; text?: string; code?: number }) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const onDone = () => {
    res.end();
  };

  entry.emitter.on('output', onOutput);
  entry.emitter.on('done', onDone);

  req.on('close', () => {
    entry.emitter.off('output', onOutput);
    entry.emitter.off('done', onDone);
    releaseCommand(runId);
  });
});

app.post('/_sra/_api/scripts/stop/:runId', (req, res) => {
  const { runId } = req.params;
  const entry = getProcessByRunId(runId);

  if (!entry) {
    res.status(404).json({ error: 'Process not found' });
    return;
  }

  const stopped = stopProcessByRunId(runId);
  res.json({ stopped });
});

app.post('/_sra/_api/kilo', (req, res) => {
  const { text, projectDir = DEFAULT_PROJECT, cli = 'kilo' } = req.body as { text: string; projectDir?: string; cli?: 'kilo' | 'claude' };

  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const command = cli === 'claude'
    ? `claude -p --output-format stream-json --verbose --dangerously-skip-permissions ${JSON.stringify(text)}`
    : `kilo run -c ${JSON.stringify(text)}`;
  const runId = startKilo(command, getProjectDir(projectDir), cli === 'claude' ? 'stream-json' : undefined);
  res.json({ runId });
});

app.get('/_sra/_api/kilo/runs', (_req, res) => {
  res.json(listKiloRuns());
});

app.get('/_sra/_api/kilo/output/:runId', (req, res) => {
  const { runId } = req.params;
  const run = getKiloRun(runId);
  if (!run) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
    res.write(`data: ${JSON.stringify({ type: 'stderr', text: 'Kilo run not found\n' })}\n\n`);
    res.write(`data: ${JSON.stringify({ type: 'exit', code: 1 })}\n\n`);
    res.end();
    return;
  }
  streamKiloOutput(run, req, res);
});

app.post('/_sra/_api/git/commit', (req, res) => {
  const { message, projectDir = DEFAULT_PROJECT } = req.body as { message: string; projectDir?: string };

  if (!message?.trim()) {
    res.status(400).json({ error: 'Commit message is required' });
    return;
  }

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  exec(
    `git add -A && git commit -m ${JSON.stringify(message.trim())}`,
    { cwd: getProjectDir(projectDir), timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) {
        res.status(500).json({ error: (stdout + stderr).trim() || err.message });
        return;
      }
      res.json({ output: (stdout + stderr).trim() });
    }
  );
});

app.get('/_sra/_api/git/changed', (req, res) => {
  const { projectDir = DEFAULT_PROJECT } = req.query as { projectDir?: string };

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  try {
    const output = execSync('git status --porcelain', {
      cwd: getProjectDir(projectDir),
      encoding: 'utf-8',
    });
    const files = output
      .split('\n')
      .filter(Boolean)
      .map((line: string) => {
        const status = line.slice(0, 2).trim();
        const file = line.slice(3);
        return { status, file };
      });
    res.json({ files });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const frontendDist = path.join(__dirname, '../../frontend/dist');
  app.use('/_sra', express.static(frontendDist));
  app.get('/_sra/*splat', (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });

  app.get('/', (req, res) => {
    if (req.accepts('html')) {
      return res.redirect(302, '/_sra/');
    }
    res.json({ message: 'API is running' });
  });
} else {
  app.use('/_sra', createProxyMiddleware({
    target: FRONTEND_URL,
    changeOrigin: true,
    ws: true,
    pathRewrite: { '^/': '/_sra/' }
  }));
}

app.get('/', (req, res) => {
  if (req.accepts('html')) {
    return res.redirect(302, '/_sra/');
  }
  res.json({ message: 'API is running' });
});

const HOST = process.env.HOST || '0.0.0.0';

function setupShutdownHooks(): void {
  const shutdown = () => {
    killAllProcesses();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', () => { killAllProcesses(); });
  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err);
    shutdown();
  });
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled rejection:', err);
    shutdown();
  });
}

setupShutdownHooks();
loadKiloState();

const server = app.listen(PORT, HOST, () => {
  console.log(`Server started on ${HOST}:${PORT}`);
});
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Error: port ${PORT} is already in use. Run "npm run kill" to free it.`);
    process.exit(1);
  }
  throw err;
});
