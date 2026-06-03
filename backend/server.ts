import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { startProcess, stopProcess, startCommand, releaseCommand, stopProcessByRunId, getProcessByRunId, listProcesses, killAllProcesses } from './processManager';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 9901;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:9902';
const PROJECT_DIR = '/home/chimin/works/shell-runner-app';

app.use(cors());
app.use(express.json());

app.get('/_sra/_api/scripts', (_req, res) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf-8'));
  res.json(pkg.scripts);
});

app.post('/_sra/_api/scripts/run', (req, res) => {
  const { script } = req.body as { script: string };

  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf-8'));
  const scripts = pkg.scripts as Record<string, string>;

  if (!scripts[script]) {
    res.status(404).json({ error: 'Script not found' });
    return;
  }

  try {
    const runId = startProcess(script, `npm run ${script}`, PROJECT_DIR);
    res.json({ runId, script });
  } catch (err) {
    res.status(409).json({ error: (err as Error).message });
  }
});

app.get('/_sra/_api/scripts/output/:runId', (req, res) => {
  const { runId } = req.params;
  const entry = getProcessByRunId(runId);

  if (!entry) {
    res.status(404).json({ error: 'Process not found' });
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

  const stopped = stopProcess(entry.name);
  res.json({ stopped });
});

app.post('/_sra/_api/kilo', (req, res) => {
  const { text } = req.body as { text: string };

  if (!text) {
    res.status(400).json({ error: 'Text is required' });
    return;
  }

  const command = `kilo run -c ${JSON.stringify(text)}`;
  const runId = startCommand(command, PROJECT_DIR);
  res.json({ runId });
});

app.get('/_sra/_api/scripts/status', (_req, res) => {
  res.json(listProcesses());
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

app.listen(PORT, HOST, () => {
  console.log(`Server started on ${HOST}:${PORT}`);
});
