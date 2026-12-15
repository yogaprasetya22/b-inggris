/** Riwayat Tanya AI per siswa (ikut akun, tersinkron antar perangkat) */
import { getDb, parseJsonSafe } from './db.ts';

type SqlRow = Record<string, any>;

let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS chat_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_conv_student ON chat_conversations(student_id, updated_at);
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        examples_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_msg_conv ON chat_messages(conversation_id, id);
    `);
    ready = true;
  }
  return d;
}

export interface ChatMessageRow {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  examples?: Array<{ en: string; id: string; note?: string }>;
}

function owned(studentId: string, conversationId: number): boolean {
  return Boolean(
    db().prepare('SELECT 1 FROM chat_conversations WHERE id = ? AND student_id = ?').get(conversationId, studentId)
  );
}

export function listConversations(studentId: string) {
  return (
    db()
      .prepare(
        `SELECT c.id, c.title, c.updated_at, (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id) AS count
         FROM chat_conversations c WHERE c.student_id = ? ORDER BY c.updated_at DESC LIMIT 100`
      )
      .all(studentId) as SqlRow[]
  )
    .filter((r) => Number(r.count) > 0)
    .map((r) => ({ id: Number(r.id), title: String(r.title), updatedAt: String(r.updated_at), count: Number(r.count) }));
}

export function getConversation(studentId: string, conversationId: number): ChatMessageRow[] | null {
  if (!owned(studentId, conversationId)) return null;
  return (
    db()
      .prepare('SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC')
      .all(conversationId) as SqlRow[]
  ).map((r) => ({
    id: `m${r.id}`,
    role: r.role,
    text: String(r.text),
    examples: parseJsonSafe(r.examples_json, undefined),
  }));
}

export function deleteConversation(studentId: string, conversationId: number): boolean {
  if (!owned(studentId, conversationId)) return false;
  db().prepare('DELETE FROM chat_messages WHERE conversation_id = ?').run(conversationId);
  db().prepare('DELETE FROM chat_conversations WHERE id = ?').run(conversationId);
  return true;
}

/** Pastikan percakapan ada (buat baru kalau id kosong / bukan milik siswa) */
export function ensureConversation(studentId: string, conversationId: number | null, firstQuestion: string): number {
  if (conversationId && owned(studentId, conversationId)) return conversationId;
  const now = new Date().toISOString();
  const title = firstQuestion.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Percakapan baru';
  const r = db()
    .prepare('INSERT INTO chat_conversations (student_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(studentId, title, now, now);
  return Number(r.lastInsertRowid);
}

export function appendMessage(
  conversationId: number,
  role: 'user' | 'assistant',
  text: string,
  examples?: unknown[]
): string {
  const now = new Date().toISOString();
  const r = db()
    .prepare('INSERT INTO chat_messages (conversation_id, role, text, examples_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(conversationId, role, text, examples?.length ? JSON.stringify(examples) : null, now);
  db().prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
  return `m${r.lastInsertRowid}`;
}

/** Riwayat untuk memori AI */
export function historyForAi(studentId: string, conversationId: number) {
  return (getConversation(studentId, conversationId) || []).map((m) => ({ role: m.role, text: m.text }));
}
