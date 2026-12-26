/**
 * Bagikan DevEnglish ke internet lewat ngrok (mode produksi).
 *
 *   npm run share
 *   SHARE_PASSWORD=rahasia123 npm run share   → pengunjung wajib login (user: belajar)
 *   NGROK_DOMAIN=nama.ngrok-free.dev npm run share  → pakai domain tetap milikmu (atau taruh di .env)
 *
 * Langkah: build → server produksi (vite preview + API) → tunnel ngrok → cetak link.
 * Ctrl+C menghentikan keduanya.
 */
import { spawn, spawnSync } from 'node:child_process';

// .env (tidak di-commit) boleh berisi NGROK_DOMAIN & SHARE_PASSWORD supaya link & login tetap sama tiap restart
try {
  process.loadEnvFile('.env');
} catch {
  // tanpa .env
}

const PORT = Number(process.env.PORT) || 4180;
const children = [];

function stopAll(code = 0) {
  for (const c of children) {
    try {
      c.kill('SIGTERM');
    } catch {
      // sudah berhenti
    }
  }
  process.exit(code);
}
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

if (!process.env.SKIP_BUILD) {
  console.log('1/3  Build produksi…');
  const build = spawnSync(npx, ['vite', 'build'], { stdio: 'inherit' });
  if (build.status !== 0) stopAll(build.status || 1);
}

console.log(`2/3  Menjalankan server di port ${PORT}…`);
const server = spawn(npx, ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: process.env,
});
children.push(server);
server.on('exit', (code) => {
  console.error(`Server berhenti (code ${code})`);
  stopAll(code || 1);
});

async function waitFor(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // belum siap
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

if (!(await waitFor(`http://localhost:${PORT}/api/ui-config`))) {
  console.error('Server tidak siap dalam 30 detik.');
  stopAll(1);
}

console.log('3/3  Membuka tunnel ngrok…');
const args = ['http', String(PORT), '--log', 'stdout', '--log-format', 'json'];
if (process.env.NGROK_DOMAIN) args.push('--url', process.env.NGROK_DOMAIN);
if (process.env.SHARE_PASSWORD) args.push('--basic-auth', `belajar:${process.env.SHARE_PASSWORD}`);
const ngrok = spawn('ngrok', args, { stdio: ['ignore', 'pipe', 'inherit'] });
children.push(ngrok);
ngrok.on('exit', (code) => {
  console.error(`ngrok berhenti (code ${code})`);
  stopAll(code || 1);
});

let announced = false;
let buffer = '';
ngrok.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.lvl === 'eror' || msg.err) console.error('ngrok:', msg.err || msg.msg);
    if (!announced && msg.url && String(msg.url).startsWith('https://')) {
      announced = true;
      console.log('\n────────────────────────────────────────────');
      console.log(`  DevEnglish online: ${msg.url}`);
      if (process.env.SHARE_PASSWORD) console.log(`  Login: belajar / ${process.env.SHARE_PASSWORD}`);
      console.log('  Ctrl+C untuk berhenti');
      console.log('────────────────────────────────────────────\n');
    }
  }
});
