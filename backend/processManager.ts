import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';

interface ProcessEntry {
  name: string;
  runId: string;
  process: ChildProcess;
  emitter: EventEmitter;
  startTime: number;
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
  };

  processes.set(scriptName, entry);

  child.stdout!.on('data', (data: Buffer) => {
    emitter.emit('output', { type: 'stdout', text: data.toString() });
  });

  child.stderr!.on('data', (data: Buffer) => {
    emitter.emit('output', { type: 'stderr', text: data.toString() });
  });

  child.on('close', (code: number) => {
    emitter.emit('output', { type: 'exit', code });
    emitter.emit('done');
    processes.delete(scriptName);
  });

  child.on('error', (err: Error) => {
    emitter.emit('output', { type: 'stderr', text: err.message });
    emitter.emit('done');
    processes.delete(scriptName);
  });

  return runId;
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

export function getProcess(scriptName: string): ProcessEntry | undefined {
  return processes.get(scriptName);
}

export function getProcessByRunId(runId: string): ProcessEntry | undefined {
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
  for (const [name] of processes) {
    stopProcess(name);
  }
}
