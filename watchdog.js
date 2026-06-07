#!/usr/bin/env node

const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const CHECK_INTERVAL = 60000;
const STARTUP_GRACE = 10000;

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'voyp.json'), 'utf8'));

function runHealthcheck() {
  try {
    execSync(config.healthcheck, { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

let childProcess = null;
let isRestarting = false;

function startDev() {
  if (childProcess) {
    console.log('\n[watchdog] Stopping existing process...');
    childProcess.kill('SIGTERM');
    childProcess = null;
  }

  console.log(`[watchdog] Starting: ${config.cmd}`);
  const [bin, ...args] = config.cmd.split(' ');
  childProcess = spawn(bin, args, {
    stdio: 'inherit',
    shell: true,
  });

  childProcess.on('exit', (code) => {
    console.log(`[watchdog] Process exited with code ${code}`);
    childProcess = null;
  });
}

async function monitor() {
  if (isRestarting) return;

  const healthy = runHealthcheck();

  if (!healthy) {
    isRestarting = true;
    console.log('[watchdog] Healthcheck failed. Restarting...');
    startDev();
    await new Promise((r) => setTimeout(r, STARTUP_GRACE));
    isRestarting = false;
  }
}

startDev();

setTimeout(() => {
  console.log('[watchdog] Starting health monitoring...');
  setInterval(monitor, CHECK_INTERVAL);
}, STARTUP_GRACE);
