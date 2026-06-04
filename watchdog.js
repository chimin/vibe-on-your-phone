#!/usr/bin/env node

const { spawn } = require('child_process');
const http = require('http');

const PORTS = [9901, 9902];
const CHECK_INTERVAL = 60000;
const STARTUP_GRACE = 10000;

function checkPort(port) {
  return new Promise((resolve) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: '/', method: 'GET', timeout: 3000 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}

async function checkAllPorts() {
  const results = await Promise.all(PORTS.map(checkPort));
  return results.every(Boolean);
}

let childProcess = null;
let isRestarting = false;

function startDev() {
  if (childProcess) {
    console.log('\n[watchdog] Stopping existing dev servers...');
    childProcess.kill('SIGTERM');
    childProcess = null;
  }

  console.log('[watchdog] Starting npm run dev...');
  childProcess = spawn('npm', ['run', 'dev'], {
    cwd: '/home/chimin/works/shell-runner-app',
    stdio: 'inherit',
    shell: true,
  });

  childProcess.on('exit', (code) => {
    console.log(`[watchdog] Dev process exited with code ${code}`);
    childProcess = null;
  });
}

async function monitor() {
  if (isRestarting) return;

  const allUp = await checkAllPorts();

  if (!allUp) {
    isRestarting = true;
    console.log(`[watchdog] A port is down (9901: ${await checkPort(9901)}, 9902: ${await checkPort(9902)}). Restarting...`);
    startDev();
    await new Promise((r) => setTimeout(r, STARTUP_GRACE));
    isRestarting = false;
  }
}

startDev();

setTimeout(() => {
  console.log('[watchdog] Starting port monitoring...');
  setInterval(monitor, CHECK_INTERVAL);
}, STARTUP_GRACE);
