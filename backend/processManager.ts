import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';

// Strip ANSI escape sequences and normalize line endings from PTY output
function cleanOutput(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')  // CSI sequences
    .replace(/\x1b[()][AB012]/g, '')          // character set
    .replace(/\x1b./g, '')                    // other escapes
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

export interface OutputEvent {
  type: string;
  text?: string;
  code?: number;
}

interface ProcessEntry {
  name: string;
  runId: string;
  process: ChildProcess;
  emitter: EventEmitter;
  startTime: number;
  outputBuffer: OutputEvent[];
  finished: boolean;
}

const processes = new Map<string, ProcessEntry>();

function generateRunId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function startProcess(scriptName: string, command: string, cwd: string): string {
  if (processes.has(scriptName)) {
    throw new Error(`Script "${scriptName}" is already running`);
  }

  const runId = generateRunId();
  const emitter = new EventEmitter();

  const child = spawn(command, {
    cwd,
    shell: true,
    detached: true,
  });

  const entry: ProcessEntry = {
    name: scriptName,
    runId,
    process: child,
    emitter,
    startTime: Date.now(),
    outputBuffer: [],
    finished: false,
  };

  processes.set(scriptName, entry);

  child.stdout!.on('data', (data: Buffer) => {
    const event: OutputEvent = { type: 'stdout', text: data.toString() };
    entry.outputBuffer.push(event);
    emitter.emit('output', event);
  });

  child.stderr!.on('data', (data: Buffer) => {
    const event: OutputEvent = { type: 'stderr', text: data.toString() };
    entry.outputBuffer.push(event);
    emitter.emit('output', event);
  });

  child.on('close', (code: number) => {
    const event: OutputEvent = { type: 'exit', code };
    entry.outputBuffer.push(event);
    entry.finished = true;
    emitter.emit('output', event);
    emitter.emit('done');
    processes.delete(scriptName);
  });

  child.on('error', (err: Error) => {
    const event: OutputEvent = { type: 'stderr', text: err.message };
    entry.outputBuffer.push(event);
    entry.finished = true;
    emitter.emit('output', event);
    emitter.emit('done');
    processes.delete(scriptName);
  });

  return runId;
}

export function startCommand(command: string, cwd: string): string {
  const runId = generateRunId();
  const emitter = new EventEmitter();

  // Use 'script' to provide a PTY so kilo produces output when not in a terminal
  const child = spawn('script', ['-q', '-c', command, '/dev/null'], {
    cwd,
    shell: false,
  });

  const entry: ProcessEntry = {
    name: command,
    runId,
    process: child,
    emitter,
    startTime: Date.now(),
    outputBuffer: [],
    finished: false,
  };

  processes.set(runId, entry);

  child.stdout!.on('data', (data: Buffer) => {
    const text = cleanOutput(data.toString());
    if (!text) return;
    const event: OutputEvent = { type: 'stdout', text };
    entry.outputBuffer.push(event);
    emitter.emit('output', event);
  });

  child.stderr!.on('data', (data: Buffer) => {
    const text = cleanOutput(data.toString());
    if (!text) return;
    const event: OutputEvent = { type: 'stderr', text };
    entry.outputBuffer.push(event);
    emitter.emit('output', event);
  });

  child.on('close', (code: number) => {
    const event: OutputEvent = { type: 'exit', code };
    entry.outputBuffer.push(event);
    entry.finished = true;
    emitter.emit('output', event);
    emitter.emit('done');
    // Keep entry in map so late SSE subscribers can replay buffered output
  });

  child.on('error', (err: Error) => {
    const event: OutputEvent = { type: 'stderr', text: err.message };
    entry.outputBuffer.push(event);
    entry.finished = true;
    emitter.emit('output', event);
    emitter.emit('done');
  });

  return runId;
}

export function releaseCommand(runId: string): void {
  processes.delete(runId);
}

export function stopProcess(scriptName: string): boolean {
  const entry = processes.get(scriptName);
  if (!entry) return false;

  try {
    process.kill(-entry.process.pid!, 'SIGTERM');
  } catch {
    entry.process.kill('SIGKILL');
  }

  return true;
}

export function stopProcessByRunId(runId: string): boolean {
  const entry = processes.get(runId);
  if (!entry) return false;

  try {
    process.kill(-entry.process.pid!, 'SIGTERM');
  } catch {
    entry.process.kill('SIGKILL');
  }

  return true;
}

export function getProcess(scriptName: string): ProcessEntry | undefined {
  return processes.get(scriptName);
}

export function getProcessByRunId(runId: string): ProcessEntry | undefined {
  const direct = processes.get(runId);
  if (direct) return direct;
  for (const entry of processes.values()) {
    if (entry.runId === runId) return entry;
  }
  return undefined;
}

export function listProcesses(): { name: string; runId: string; startTime: number }[] {
  return Array.from(processes.values()).map((e) => ({
    name: e.name,
    runId: e.runId,
    startTime: e.startTime,
  }));
}

export function killAllProcesses(): void {
  for (const [key] of processes) {
    const entry = processes.get(key);
    if (entry) {
      try {
        process.kill(-entry.process.pid!, 'SIGTERM');
      } catch {
        entry.process.kill('SIGKILL');
      }
    }
  }
}
