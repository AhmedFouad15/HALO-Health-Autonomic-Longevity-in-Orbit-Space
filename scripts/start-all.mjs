import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const dbFile = path.join(backendDir, 'database', 'space_health.db');

const demoMode = process.env.DEMO_MODE ?? 'true';

// 0. Ensure backend/node_modules is installed (for fresh clones where only root npm install was run)
const backendNodeModules = path.join(backendDir, 'node_modules');
if (!fs.existsSync(backendNodeModules)) {
  console.log('[HALO Launcher] Installing backend dependencies...');
  await new Promise((resolve, reject) => {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const installProc = spawn(npmCmd, ['install'], {
      cwd: backendDir,
      stdio: 'inherit',
      shell: true,
    });
    installProc.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`backend npm install exited with code ${code}`))
    );
  });
}

// 1. Ensure the SQLite database is seeded & evaluated on first run
if (!fs.existsSync(dbFile)) {
  console.log('[HALO Launcher] Seeding initial SQLite database...');
  await new Promise((resolve, reject) => {
    const seedProc = spawn(
      process.execPath,
      [
        '-e',
        'const { seedDatabase } = require("./database/seed"); const { evaluateAll } = require("./services/healthEngine"); seedDatabase(); evaluateAll(); console.log("Database seeded and evaluated.");',
      ],
      { cwd: backendDir, stdio: 'inherit' }
    );
    seedProc.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Seed exited with code ${code}`))
    );
  });
}

// 2. Start Backend API on port 3001
console.log('[HALO Launcher] Starting Backend API on http://localhost:3001 ...');
const backendProc = spawn(process.execPath, ['server.js'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: process.env.BACKEND_PORT || '3001',
    DEMO_MODE: demoMode,
  },
});

// 3. Start Frontend + Proxy Server on port 3000
console.log('[HALO Launcher] Starting Frontend & Proxy on http://localhost:3000 ...');
const tsxCli = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const frontendProc = spawn(process.execPath, [tsxCli, 'server.ts'], {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: process.env.PORT || '3000',
    BACKEND_URL: process.env.BACKEND_URL || 'http://127.0.0.1:3001',
    DEMO_MODE: demoMode,
    VITE_DEMO_MODE: demoMode,
  },
});

function shutdown() {
  backendProc.kill();
  frontendProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

backendProc.on('exit', (code) => {
  if (code !== 0 && code !== null) {
    console.error(`[HALO Launcher] Backend exited with code ${code}`);
  }
});

frontendProc.on('exit', (code) => {
  backendProc.kill();
  process.exit(code ?? 0);
});
