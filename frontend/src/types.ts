export type KiloStatus = 'idle' | 'running' | 'disconnected' | 'reconnecting';

export interface Scripts {
  [key: string]: string;
}

export interface OutputLine {
  type: 'stdout' | 'stderr' | 'exit';
  text?: string;
  code?: number;
}

export interface RunInfo {
  runId: string;
  script: string;
  output: OutputLine[];
  running: boolean;
}
