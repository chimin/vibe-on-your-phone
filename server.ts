import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { execSync, exec } from 'child_process';
import { startProcess, stopProcess, releaseCommand, stopProcessByRunId, getProcessByRunId, listProcesses, killAllProcesses } from './backend/processManager';
import { startKilo, loadKiloState, getKiloRun, listKiloRuns, streamKiloOutput } from './backend/kiloManager';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || (process.env.NODE_ENV === 'production' ? 0 : 9901);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:9902';

let _voyp: { baseDir?: string; defaultProject?: string } = {};
try { _voyp = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'voyp.json'), 'utf-8')); } catch {}
const SINGLE_PROJECT = !_voyp.baseDir && !_voyp.defaultProject;
const BASE_DIR = _voyp.baseDir ?? path.dirname(process.cwd());
const DEFAULT_PROJECT = _voyp.defaultProject ?? path.basename(process.cwd());

function getProjectDir(projectDir: string): string {
  return path.join(BASE_DIR, projectDir);
}

function validateProject(projectDir: string): boolean {
  const fullPath = getProjectDir(projectDir);
  return fs.existsSync(path.join(fullPath, 'package.json'));
}

app.use(cors());
app.use(express.json());

app.get('/_voyp/_api/projects', (_req, res) => {
  if (SINGLE_PROJECT) {
    res.json({ projects: [DEFAULT_PROJECT], default: DEFAULT_PROJECT });
    return;
  }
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

app.get('/_voyp/_api/scripts', (req, res) => {
  const projectDir = (req.query.projectDir as string) || DEFAULT_PROJECT;
  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(getProjectDir(projectDir), 'package.json'), 'utf-8'));
  res.json(pkg.scripts);
});

app.post('/_voyp/_api/scripts/run', (req, res) => {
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

app.get('/_voyp/_api/scripts/output/:runId', (req, res) => {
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

app.post('/_voyp/_api/scripts/stop/:runId', (req, res) => {
  const { runId } = req.params;
  const entry = getProcessByRunId(runId);

  if (!entry) {
    res.status(404).json({ error: 'Process not found' });
    return;
  }

  const stopped = stopProcessByRunId(runId);
  res.json({ stopped });
});

function getClaudeSessions(projectDir: string): Array<{ id: string; name: string; timestamp: string }> {
  const fullPath = getProjectDir(projectDir);
  const encoded = fullPath.replace(/\//g, '-');
  const claudeProjectDir = path.join(os.homedir(), '.claude', 'projects', encoded);

  if (!fs.existsSync(claudeProjectDir)) return [];

  let files: Array<{ id: string; file: string; mtime: number }>;
  try {
    files = fs.readdirSync(claudeProjectDir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => {
        const file = path.join(claudeProjectDir, f);
        return { id: f.replace('.jsonl', ''), file, mtime: fs.statSync(file).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 20);
  } catch {
    return [];
  }

  const sessions: Array<{ id: string; name: string; timestamp: string }> = [];
  for (const { id, file } of files) {
    let name = '';
    let timestamp = '';
    try {
      const firstLine = fs.readFileSync(file, 'utf-8').split('\n')[0];
      const o = JSON.parse(firstLine) as {
        type: string;
        operation?: string;
        timestamp?: string;
        content?: string;
      };
      if (o.type === 'queue-operation' && o.operation === 'enqueue') {
        name = (o.content ?? '').slice(0, 80);
        timestamp = o.timestamp ?? '';
      }
    } catch {}
    sessions.push({ id, name, timestamp });
  }
  return sessions;
}

function getKiloSessions(projectDir: string): Array<{ id: string; name: string; timestamp: string }> {
  try {
    const out = execSync('kilo session list --format json -n 20', {
      cwd: getProjectDir(projectDir),
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const rows = JSON.parse(out) as Array<{ id: string; title: string; updated: number }>;
    return rows.map(({ id, title, updated }) => ({
      id,
      name: title,
      timestamp: new Date(updated).toISOString(),
    }));
  } catch {
    return [];
  }
}

app.get('/_voyp/_api/claude/sessions', (req, res) => {
  const { projectDir = DEFAULT_PROJECT } = req.query as { projectDir?: string };
  res.json(getClaudeSessions(projectDir));
});

app.get('/_voyp/_api/kilo/sessions', (req, res) => {
  const { projectDir = DEFAULT_PROJECT } = req.query as { projectDir?: string };
  res.json(getKiloSessions(projectDir));
});

app.post('/_voyp/_api/kilo', (req, res) => {
  const { text, projectDir = DEFAULT_PROJECT, cli = 'kilo', sessionId } = req.body as {
    text: string; projectDir?: string; cli?: 'kilo' | 'claude'; sessionId?: string;
  };

  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  let command: string;
  if (cli === 'claude') {
    const resumeFlag = sessionId ? `--resume ${JSON.stringify(sessionId)} ` : '';
    command = `claude -p --output-format stream-json --verbose --dangerously-skip-permissions ${resumeFlag}${JSON.stringify(text)}`;
  } else {
    const sessionFlag = sessionId ? `--session ${JSON.stringify(sessionId)} ` : '-c ';
    command = `kilo run ${sessionFlag}${JSON.stringify(text)}`;
  }
  const runId = startKilo(command, getProjectDir(projectDir), cli === 'claude' ? 'stream-json' : undefined);
  res.json({ runId });
});

app.get('/_voyp/_api/kilo/runs', (_req, res) => {
  res.json(listKiloRuns());
});

app.get('/_voyp/_api/kilo/output/:runId', (req, res) => {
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

app.get('/_voyp/_api/git/diff', (req, res) => {
  const { projectDir = DEFAULT_PROJECT, file } = req.query as { projectDir?: string; file?: string };

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  if (!file) {
    res.status(400).json({ error: 'file is required' });
    return;
  }

  try {
    const cwd = getProjectDir(projectDir);
    let diff: string;
    try {
      diff = execSync(`git diff HEAD -- ${JSON.stringify(file)}`, { cwd, encoding: 'utf-8' });
    } catch {
      diff = '';
    }
    // For untracked files, show the full file content as an addition
    if (!diff) {
      try {
        diff = execSync(`git diff --no-index /dev/null ${JSON.stringify(file)}`, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
      } catch (e) {
        diff = (e as { stdout?: string }).stdout ?? '';
      }
    }
    res.json({ diff });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/_voyp/_api/git/image-diff', (req, res) => {
  const { projectDir = DEFAULT_PROJECT, file } = req.query as { projectDir?: string; file?: string };

  if (!validateProject(projectDir)) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  if (!file) {
    res.status(400).json({ error: 'file is required' });
    return;
  }

  const cwd = getProjectDir(projectDir);

  let current: string | null = null;
  try {
    current = fs.readFileSync(path.join(cwd, file)).toString('base64');
  } catch {}

  let old: string | null = null;
  try {
    old = execSync(`git show HEAD:${JSON.stringify(file)}`, { cwd, encoding: 'buffer' }).toString('base64');
  } catch {}

  res.json({ current, old });
});

app.post('/_voyp/_api/git/commit', (req, res) => {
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

app.get('/_voyp/_api/git/changed', (req, res) => {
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
  const frontendDist = path.join(__dirname, '../frontend/dist');
  app.use('/_voyp', express.static(frontendDist));
  app.get('/_voyp/*splat', (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });

  app.get('/', (req, res) => {
    if (req.accepts('html')) {
      return res.redirect(302, '/_voyp/');
    }
    res.json({ message: 'API is running' });
  });
} else {
  app.use('/_voyp', createProxyMiddleware({
    target: FRONTEND_URL,
    changeOrigin: true,
    ws: true,
    pathRewrite: { '^/': '/_voyp/' }
  }));
}

app.get('/', (req, res) => {
  if (req.accepts('html')) {
    return res.redirect(302, '/_voyp/');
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
  const addr = server.address() as { port: number };
  console.log(`Server started on ${HOST}:${addr.port}`);
});
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Error: port ${PORT} is already in use. Run "npm run kill" to free it.`);
    process.exit(1);
  }
  throw err;
});
