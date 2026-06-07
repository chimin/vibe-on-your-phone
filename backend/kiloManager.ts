import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';

const LOG_DIR = '/tmp/voyp-kilo-logs';
const STATE_FILE = '/tmp/voyp-kilo-state.json';

function clean(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\x1b[()][AB012]/g, '')
    .replace(/\x1b./g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

interface KiloRun {
  runId: string;
  pid: number;
  logFile: string;
  exitFile: string;
  startTime: number;
  cwd: string;
  finished: boolean;
  exitCode: number | undefined;
  format?: 'stream-json';
  emitter: EventEmitter;
}

type Persisted = Omit<KiloRun, 'emitter'>;

const runs = new Map<string, KiloRun>();

function genId(): string {
  return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function persist() {
  const data: Persisted[] = [...runs.values()].map(({ emitter: _e, ...r }) => r);
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(data)); } catch {}
}

function attachWatcher(run: KiloRun) {
  let timer: NodeJS.Timeout | null = null;

  const finish = (code: number) => {
    if (timer) { clearInterval(timer); timer = null; }
    if (run.finished) return;
    run.finished = true;
    run.exitCode = code;
    persist();
    run.emitter.emit('done', code);
  };

  const check = () => {
    if (run.finished) { if (timer) { clearInterval(timer); timer = null; } return; }
    if (fs.existsSync(run.exitFile)) {
      const code = parseInt(fs.readFileSync(run.exitFile, 'utf-8').trim()) || 0;
      finish(code);
    } else if (!alive(run.pid)) {
      finish(-1);
    }
  };

  timer = setInterval(check, 1000);
  check();
}

function parseClaudeStreamLines(lines: string[]): string {
  let out = '';
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as {
        type: string;
        message?: { content?: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }> };
      };
      if (o.type === 'assistant' && o.message) {
        for (const b of o.message.content ?? []) {
          if (b.type === 'text' && b.text) out += b.text;
          if (b.type === 'tool_use') {
            const i = b.input ?? {};
            const detail = b.name === 'Bash'
              ? ': ' + String(i['command'] ?? '').split('\n')[0].slice(0, 80)
              : (i['file_path'] || i['pattern'] || i['path'])
                ? ': ' + String(i['file_path'] ?? i['pattern'] ?? i['path']).slice(0, 80)
                : '';
            out += `\n[${b.name}${detail}]\n`;
          }
        }
      }
    } catch {}
  }
  return out;
}

export function startKilo(command: string, cwd: string, format?: 'stream-json'): string {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const runId = genId();
  const logFile = path.join(LOG_DIR, `${runId}.log`);
  const exitFile = path.join(LOG_DIR, `${runId}.exit`);

  fs.writeFileSync(logFile, '');

  const logFd = fs.openSync(logFile, 'a');
  // Detach fully: kilo outlives the backend. Exit code written to exitFile.
  const child = spawn('bash', ['-c', `${command}; echo $? > ${JSON.stringify(exitFile)}`], {
    cwd,
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
  const pid = child.pid!;
  fs.closeSync(logFd);

  const run: KiloRun = {
    runId, pid, logFile, exitFile,
    startTime: Date.now(), cwd,
    finished: false, exitCode: undefined,
    format,
    emitter: new EventEmitter(),
  };
  runs.set(runId, run);
  persist();
  attachWatcher(run);
  return runId;
}

export function loadKiloState() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  if (!fs.existsSync(STATE_FILE)) return;
  try {
    const data: Persisted[] = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
    for (const r of data) {
      if (runs.has(r.runId)) continue;
      const run: KiloRun = { ...r, emitter: new EventEmitter() };
      if (!r.finished) {
        if (fs.existsSync(r.exitFile)) {
          run.finished = true;
          run.exitCode = parseInt(fs.readFileSync(r.exitFile, 'utf-8').trim()) || 0;
        } else if (!alive(r.pid)) {
          run.finished = true;
        } else {
          attachWatcher(run);
        }
      }
      runs.set(r.runId, run);
    }
    persist();
  } catch {}
}

export function getKiloRun(runId: string): KiloRun | undefined {
  return runs.get(runId);
}

export function listKiloRuns() {
  return [...runs.values()].map(({ runId, pid, startTime, cwd, finished, exitCode }) =>
    ({ runId, pid, startTime, cwd, finished, exitCode })
  );
}

export function streamKiloOutput(run: KiloRun, req: Request, res: Response): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  let offset = 0;
  let closed = false;
  let watcher: fs.FSWatcher | null = null;
  let lineBuffer = '';

  const send = (data: object) => {
    if (!closed) res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const flush = () => {
    try {
      const size = fs.statSync(run.logFile).size;
      if (size <= offset) return;
      const buf = Buffer.alloc(size - offset);
      const fd = fs.openSync(run.logFile, 'r');
      fs.readSync(fd, buf, 0, buf.length, offset);
      fs.closeSync(fd);
      offset = size;
      if (run.format === 'stream-json') {
        lineBuffer += buf.toString();
        const lines = lineBuffer.split('\n');
        lineBuffer = lines.pop() ?? '';
        const text = parseClaudeStreamLines(lines);
        if (text) send({ type: 'stdout', text });
      } else {
        const text = clean(buf.toString());
        if (text) send({ type: 'stdout', text });
      }
    } catch {}
  };

  const end = (code: number) => {
    flush();
    if (run.format === 'stream-json' && lineBuffer.trim()) {
      const text = parseClaudeStreamLines([lineBuffer]);
      lineBuffer = '';
      if (text) send({ type: 'stdout', text });
    }
    send({ type: 'exit', code });
    if (!closed) res.end();
    watcher?.close();
  };

  flush();

  if (run.finished) {
    end(run.exitCode ?? -1);
    return;
  }

  try { watcher = fs.watch(run.logFile, () => flush()); } catch {}

  const onDone = (code: number) => end(code);
  run.emitter.once('done', onDone);

  req.on('close', () => {
    closed = true;
    watcher?.close();
    run.emitter.off('done', onDone);
  });
}
