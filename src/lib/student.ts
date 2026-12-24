import { getSelectedModel } from './aiModel.ts';

/**
 * Identitas siswa di browser. Kode (mis. MANGGA-1243) juga berfungsi
 * sebagai kode pemulihan untuk melanjutkan progres di perangkat lain.
 */
const STUDENT_KEY = 'dev-english-student-id';
/** Cache yang isinya milik satu siswa; dibuang saat siswa berganti */
const STUDENT_SCOPED_KEYS = [
  'dev-english-sd-progress-v1',
  'dev-english-sd-nav-v1',
  'dev-english-curriculum-v3',
];

function readStored(): string {
  try {
    return localStorage.getItem(STUDENT_KEY) || '';
  } catch {
    return '';
  }
}

function writeStored(id: string): void {
  try {
    const prev = localStorage.getItem(STUDENT_KEY);
    if (prev !== id) STUDENT_SCOPED_KEYS.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(STUDENT_KEY, id);
  } catch {
    // Mode privat / storage diblokir: tetap jalan dengan kode di memori
  }
}

let currentId = readStored();

export function getStudentId(): string {
  return currentId;
}

/** Semua request /api/* otomatis membawa kode siswa */
function installStudentHeader(): void {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('/api/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      if (currentId) headers.set('x-student-id', currentId);
      const model = getSelectedModel();
      if (model) headers.set('x-ai-model', model);
      return original(input, { ...init, headers });
    }
    return original(input, init);
  };
}

export async function initStudent(): Promise<string> {
  installStudentHeader();
  await finishGoogleLogin();
  try {
    const res = await fetch('/api/student/init', { method: 'POST' });
    const data = (await res.json()) as { studentId?: string };
    if (data.studentId) {
      currentId = data.studentId;
      writeStored(currentId);
    }
  } catch {
    // Server mati: pakai kode tersimpan (kalau ada)
  }
  return currentId;
}

/** Pindah ke progres siswa lain lewat kode pemulihan, lalu muat ulang halaman */
export async function restoreStudent(code: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/student/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; studentId?: string; error?: string };
  if (!res.ok || !data.studentId) return { ok: false, error: data.error || 'Kode tidak ditemukan.' };
  currentId = data.studentId;
  writeStored(currentId);
  window.location.reload();
  return { ok: true };
}

// ── Login Google (Supabase) ─────────────────────────────────────────────

const ACCOUNT_KEY = 'dev-english-account';

export interface Account {
  email: string;
  name: string;
  avatarUrl: string;
}

export function getAccount(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null');
  } catch {
    return null;
  }
}

/** Arahkan ke halaman login Google milik Supabase; kembali ke halaman ini membawa token */
export async function startGoogleLogin(): Promise<{ ok: boolean; error?: string }> {
  let cfg: { enabled?: boolean; url?: string } | null = null;
  try {
    const res = await fetch('/api/auth/config');
    cfg = res.ok ? await res.json() : null;
  } catch {
    cfg = null;
  }
  // Server tidak menjawab JSON: link lama / server sedang dinyalakan ulang, bukan .env yang kurang
  if (!cfg) return { ok: false, error: 'Server tidak bisa dihubungi. Muat ulang halaman, atau minta link terbaru.' };
  if (!cfg.enabled || !cfg.url) return { ok: false, error: 'Login Google belum diatur di server (.env).' };
  const redirect = window.location.origin + window.location.pathname;
  window.location.href = `${cfg.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect)}`;
  return { ok: true };
}

/** Setelah kembali dari Google: tukar token jadi kode siswa milik akun ini */
async function finishGoogleLogin(): Promise<void> {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const token = hash.get('access_token');
  const failed = hash.get('error_description');
  if (!token && !failed) return;
  // Bersihkan token dari alamat supaya tidak ikut tersalin / tersimpan di riwayat
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if (failed) {
    sessionStorage.setItem('dev-english-login-error', failed);
    return;
  }
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: token }),
    });
    const data = (await res.json()) as Account & { ok?: boolean; studentId?: string; error?: string };
    if (!data.ok || !data.studentId) throw new Error(data.error || 'Login gagal');
    currentId = data.studentId;
    writeStored(currentId);
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ email: data.email, name: data.name, avatarUrl: data.avatarUrl }));
  } catch (err) {
    sessionStorage.setItem('dev-english-login-error', (err as Error).message);
  }
}

export function takeLoginError(): string {
  const e = sessionStorage.getItem('dev-english-login-error') || '';
  sessionStorage.removeItem('dev-english-login-error');
  return e;
}

/** Keluar: browser ini mulai sebagai siswa baru; progres akun tetap aman di server */
export function logout(): void {
  try {
    localStorage.removeItem(ACCOUNT_KEY);
    localStorage.removeItem(STUDENT_KEY);
    STUDENT_SCOPED_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    // abaikan
  }
  window.location.reload();
}
