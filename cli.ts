#!/usr/bin/env node
export {};
process.env.NODE_ENV = 'production';
await import('./server.js');
