/**
 * Login Google lewat Supabase. Supabase hanya memastikan siapa penggunanya;
 * progres tetap di SQLite lokal, terikat ke kode siswa (mis. MANGGA-1243).
 */
import { getDb } from './db.ts';
import { resolveStudent } from './learning.ts';

type SqlRow = Record<string, any>;

export function authConfig() {
  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || '';
  return { enabled: Boolean(url && key), url, key };
}

let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS student_accounts (
      auth_user_id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      email TEXT,
      name TEXT,
      avatar_url TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    )`);
    ready = true;
  }
  return d;
}

export interface AccountInfo {
  studentId: string;
  email: string;
  name: string;
  avatarUrl: string;
  linked: 'existing' | 'current' | 'new';
}

/** Verifikasi token ke Supabase, lalu hubungkan akun Google dengan progres siswa */
export async function loginWithSupabase(accessToken: string, currentStudentId: string): Promise<AccountInfo> {
  const { enabled, url, key } = authConfig();
  if (!enabled) throw new Error('Login Google belum dikonfigurasi di .env');
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Sesi login tidak valid atau sudah kedaluwarsa');
  const user = (await res.json()) as { id: string; email?: string; user_metadata?: Record<string, string> };
  if (!user?.id) throw new Error('Data akun tidak terbaca');

  const meta = user.user_metadata || {};
  const email = user.email || '';
  const name = meta.full_name || meta.name || email.split('@')[0] || '';
  const avatarUrl = meta.avatar_url || meta.picture || '';
  const now = new Date().toISOString();
  const d = db();

  const existing = d.prepare('SELECT student_id FROM student_accounts WHERE auth_user_id = ?').get(user.id) as
    | SqlRow
    | undefined;
  if (existing) {
    d.prepare('UPDATE student_accounts SET email = ?, name = ?, avatar_url = ?, last_login_at = ? WHERE auth_user_id = ?').run(
      email, name, avatarUrl, now, user.id
    );
    return { studentId: existing.student_id, email, name, avatarUrl, linked: 'existing' };
  }

  // Login pertama: progres di browser ini ikut ke akun, kecuali sudah milik akun lain / tamu
  const current = resolveStudent(currentStudentId).studentId;
  const takenByOther = d.prepare('SELECT 1 FROM student_accounts WHERE student_id = ?').get(current);
  let studentId = current;
  let linked: AccountInfo['linked'] = 'current';
  if (!currentStudentId || current === 'TAMU' || takenByOther) {
    studentId = resolveStudent('', { allowCreate: true }).studentId;
    linked = 'new';
  }
  d.prepare(
    'INSERT INTO student_accounts (auth_user_id, student_id, email, name, avatar_url, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(user.id, studentId, email, name, avatarUrl, now, now);
  return { studentId, email, name, avatarUrl, linked };
}

export function getAccountForStudent(studentId: string) {
  const r = db()
    .prepare('SELECT email, name, avatar_url FROM student_accounts WHERE student_id = ?')
    .get(studentId) as SqlRow | undefined;
  return r ? { email: r.email || '', name: r.name || '', avatarUrl: r.avatar_url || '' } : null;
}
