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
