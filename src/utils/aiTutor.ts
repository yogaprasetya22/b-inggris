import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findLessonAndQuestionFromDb as findLessonAndQuestion, getDb, getHandbookFromDb, logAiCall } from './db.ts';

/** Naikkan setiap kali isi prompt berubah, supaya log & eval bisa membandingkan versi */
import { DEFAULT_THEME, THEMES, type ThemeId } from './themes.ts';

export const PROMPT_VERSION = '2026-12-02.memory-grounding';
import type {
  HandbookEntry,
  AiContextStyle,
  AiResponseFormat,
  AiThreadExample,
  AiThreadMessage,
  AiThreadMeta,
  Lesson,
  Question,
  RealCaseExample,
} from '../types/dev-english.ts';

interface TurnResult {
  rawResponse: string;
  conversationId: string;
  durationSeconds: number;
}

interface PendingTurn {
  resolve: (value: TurnResult) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

// flash-low: ~1-2 dtk lebih cepat dari medium dan cukup untuk tugas tutor ini
/**
 * Urutan model yang dicoba. Daftar model agy bisa berubah sewaktu-waktu
 * (gemini-3.8-flash dihapus 2026-12-01), jadi kalau satu model ditolak,
 * otomatis pindah ke model berikutnya.
 * hydrogen-low: ~3 dtk per jawaban, tercepat saat diuji.
 */
const MODEL_CHAIN = [
  process.env.AGY_TUTOR_MODEL,
  'gemini-4-hydrogen-low',
  'claude-sonnet-5-5-low',
  'gemini-4-carbon-low',
].filter((m, i, all): m is string => Boolean(m) && all.indexOf(m) === i);
const unavailableModels = new Set<string>();

function isModelUnavailableError(err: unknown): boolean {
  return /invalid model selection|NOT_FOUND|Requested entity was not found|model.*not (found|available)/i.test(
    String((err as Error)?.message || err)
  );
}

function activeModels(preferred?: string): string[] {
  const chain = preferred ? [preferred, ...MODEL_CHAIN.filter((m) => m !== preferred)] : MODEL_CHAIN;
  const usable = chain.filter((m) => !unavailableModels.has(m));
  return usable.length ? usable : chain;
}

/** Jalankan satu turn; kalau modelnya ditolak, coba model berikutnya */
async function runWithModelFallbackRaw(
  pick: (model: string) => WarmAgyWorker,
  prompt: string,
  timeoutMs: number,
  preferred?: string,
  images?: AiImage[]
): Promise<TurnResult & { model: string }> {
  let lastErr: unknown;
  // Ada gambar: hanya model yang bisa membaca gambar (Claude Code)
  const candidates = images?.length
    ? [
        ...(preferred && cliSpecFor(preferred).vision ? [preferred] : []),
        VISION_FALLBACK_MODEL,
      ].filter((m, i, all) => all.indexOf(m) === i && !unavailableModels.has(m))
    : activeModels(preferred);
  if (images?.length && candidates.length === 0) {
    throw new Error('Membaca gambar butuh connector Claude Code (CLI claude) yang belum tersedia.');
  }
  for (const model of candidates) {
    try {
      const result = await pick(model).runTurn(prompt, timeoutMs, images);
      return { ...result, model };
    } catch (err) {
      lastErr = err;
      if (!isModelUnavailableError(err)) throw err;
      unavailableModels.add(model);
      console.warn(`[ai] model ${model} tidak tersedia, pindah ke model berikutnya`);
    }
  }
  throw lastErr;
}

/** Sama seperti runWithModelFallbackRaw, ditambah log ke tabel ai_calls */
async function runWithModelFallback(
  pick: (model: string) => WarmAgyWorker,
  prompt: string,
  timeoutMs: number,
  preferred?: string,
  images?: AiImage[],
  purpose = 'tutor'
): Promise<TurnResult & { model: string }> {
  const started = Date.now();
  try {
    const result = await runWithModelFallbackRaw(pick, prompt, timeoutMs, preferred, images);
    logAiCall({ purpose, model: result.model, promptVersion: PROMPT_VERSION, durationMs: Date.now() - started, promptChars: prompt.length, ok: true });
    return result;
  } catch (err) {
    logAiCall({
      purpose,
      model: preferred,
      promptVersion: PROMPT_VERSION,
      durationMs: Date.now() - started,
      promptChars: prompt.length,
      ok: false,
      error: (err as Error)?.message,
    });
    throw err;
  }
}

const DEFAULT_MODEL = MODEL_CHAIN[0];

/** Model pilihan siswa (dari navbar) untuk request yang sedang berjalan */
export const tutorModelContext = new AsyncLocalStorage<string | undefined>();

export interface AiModelFamily {
  id: string;
  label: string;
  efforts: string[];
}

export interface AiConnector {
  id: 'antigravity' | 'claude-code';
  label: string;
  available: boolean;
  error?: string;
  families: AiModelFamily[];
}

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];
let modelsCache: { at: number; connectors: AiConnector[]; ids: Set<string> } | null = null;

function runCli(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { env, timeout: 30_000 }, (err, out) => (err ? reject(err) : resolve(String(out))));
  });
}

async function antigravityConnector(ids: Set<string>): Promise<AiConnector> {
  const base: AiConnector = { id: 'antigravity', label: 'Antigravity (agy)', available: false, families: [] };
  try {
    const stdout = await runCli('agy', ['models'], { ...process.env, HOME: ensureIsolatedAgyHome() });
    const families = new Map<string, AiModelFamily>();
    for (const line of stdout.split('\n')) {
      const [id, rawLabel] = line.split('\t').map((x) => x?.trim());
      const m = id?.match(/^(.+)-(low|medium|high|xhigh|max)$/);
      if (!m || !rawLabel) continue; // lewati orchestrator / baris info
      ids.add(id);
      const fam = families.get(m[1]) || {
        id: m[1],
        label: rawLabel.replace(/\s*\([^)]*\)\s*$/, ''),
        efforts: [],
      };
      fam.efforts.push(m[2]);
      families.set(m[1], fam);
    }
    for (const fam of families.values()) {
      fam.efforts.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
    }
    return { ...base, available: families.size > 0, families: [...families.values()] };
  } catch (err) {
    return { ...base, error: (err as Error).message };
  }
}

async function claudeCodeConnector(ids: Set<string>): Promise<AiConnector> {
  const base: AiConnector = { id: 'claude-code', label: 'Claude Code (claude)', available: false, families: [] };
  try {
    const version = (await runCli('claude', ['--version'], process.env)).trim();
    const families = CLAUDE_CODE_MODELS.map((m) => ({ ...m, efforts: [...CLAUDE_CODE_EFFORTS] }));
    for (const f of families) for (const e of f.efforts) ids.add(`${CLAUDE_PREFIX}${f.id}:${e}`);
    return { ...base, label: `Claude Code (${version.split(' ')[0]})`, available: true, families };
  } catch (err) {
    return { ...base, error: (err as Error).message };
  }
}

/** Daftar model per connector CLI yang terpasang. Cache 10 menit. */
export async function listAiModels(): Promise<{ connectors: AiConnector[]; defaultModel: string }> {
  if (!modelsCache || Date.now() - modelsCache.at > 10 * 60_000) {
    const ids = new Set<string>();
    const connectors = await Promise.all([antigravityConnector(ids), claudeCodeConnector(ids)]);
    modelsCache = { at: Date.now(), connectors, ids };
  }
  return { connectors: modelsCache.connectors, defaultModel: DEFAULT_MODEL };
}

/** Hanya terima ID model yang benar-benar ada di daftar connector */
export function isKnownModel(id: string): boolean {
  return Boolean(id && modelsCache?.ids.has(id));
}

/** Panaskan worker untuk model yang baru dipilih supaya jawaban pertama tidak lambat */
export function prewarmModel(model: string): void {
  const m = model || DEFAULT_MODEL;
  if (isKnownModel(m)) void getPool(m).map((w) => w.prewarm());
}
// Sesi agy menumpuk riwayat tiap turn (makin lama makin lambat), jadi daur ulang lebih sering
const MAX_TURNS_PER_WORKER = Number(process.env.AGY_TUTOR_MAX_TURNS) || 4;
/**
 * Setiap pertanyaan memakai sesi AI yang bersih (tidak membawa ingatan soal/siswa lain).
 * Konteks & memori dirakit ulang oleh aplikasi di setiap prompt. Proses pengganti sudah
 * dipanaskan di latar belakang, jadi tidak menambah waktu tunggu.
 */
const FRESH_SESSION_PER_TURN = process.env.AGY_FRESH_SESSION !== 'off';
// 2 worker hangat: satu melayani, satu siap saat yang lain sibuk / sedang di-restart
const POOL_SIZE = Math.max(1, Number(process.env.AGY_TUTOR_POOL) || 2);

function ensureIsolatedAgyHome(): string {
  const agyHome = path.join(os.tmpdir(), 'dev-english-agy-home');
  const configDir = path.join(agyHome, '.gemini', 'config');
  const mcpPath = path.join(configDir, 'mcp_config.json');

  fs.mkdirSync(configDir, { recursive: true });
  if (!fs.existsSync(mcpPath)) {
    fs.writeFileSync(mcpPath, JSON.stringify({ mcpServers: {} }, null, 2), 'utf-8');
  }
  return agyHome;
}

// ---------------------------------------------------------------------------
// Connector CLI: Antigravity (agy) & Claude Code (claude)
// ID model internal: "gemini-4-hydrogen-low" (agy) atau "claude-code:<model>:<effort>"
// ---------------------------------------------------------------------------

const CLAUDE_PREFIX = 'claude-code:';

export interface AiImage {
  mediaType: string;
  data: string; // base64 tanpa prefix data:
}

/** "data:image/png;base64,AAAA" → { mediaType, data }; null kalau bukan gambar yang didukung */
export function parseImageDataUrl(url: unknown): AiImage | null {
  const m = String(url || '').match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  return m ? { mediaType: m[1], data: m[2] } : null;
}

/** Model yang dipakai kalau pesan berisi gambar dan model pilihan tidak bisa membaca gambar */
const VISION_FALLBACK_MODEL = `${CLAUDE_PREFIX}haiku:low`;

/** claude tidak punya perintah daftar model: pakai alias resmi dari `claude --help` */
export const CLAUDE_CODE_MODELS = [
  { id: 'haiku', label: 'Claude Haiku' },
  { id: 'sonnet', label: 'Claude Sonnet' },
  { id: 'opus', label: 'Claude Opus' },
  { id: 'fable', label: 'Claude Fable' },
];
export const CLAUDE_CODE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

function ensureClaudeWorkdir(): string {
  // Folder kosong supaya CLAUDE.md / setting proyek ini tidak ikut terbaca
  const dir = path.join(os.tmpdir(), 'dev-english-claude-home');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

interface ParsedResult {
  ok: boolean;
  text: string;
  error?: string;
  durationSeconds: number;
  conversationId: string;
}

interface CliSpec {
  label: string;
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  encode: (prompt: string, images?: AiImage[]) => string;
  /** Bisa membaca gambar lewat stream-json */
  vision: boolean;
  /** null = baris ini bukan hasil akhir turn */
  parse: (msg: Record<string, any>) => ParsedResult | null;
}

function cliSpecFor(model: string): CliSpec {
  if (model.startsWith(CLAUDE_PREFIX)) {
    const [, claudeModel, effort] = model.split(':');
    const env: NodeJS.ProcessEnv = { ...process.env };
    // Kalau dev server dijalankan dari dalam sesi Claude Code, jangan dianggap sesi bersarang
    delete env.CLAUDECODE;
    return {
      label: 'Claude Code',
      command: 'claude',
      args: [
        '-p',
        '--input-format', 'stream-json',
        '--output-format', 'stream-json',
        '--verbose',
        '--model', claudeModel,
        ...(effort ? ['--effort', effort] : []),
        '--tools', '',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--setting-sources', '',
        '--disable-slash-commands',
      ],
      cwd: ensureClaudeWorkdir(),
      env,
      vision: true,
      encode: (prompt, images) =>
        JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: images?.length
              ? [
                  ...images.map((img) => ({
                    type: 'image',
                    source: { type: 'base64', media_type: img.mediaType, data: img.data },
                  })),
                  { type: 'text', text: prompt },
                ]
              : prompt,
          },
        }),
      parse: (msg) =>
        msg.type === 'result'
          ? {
              ok: msg.subtype === 'success' && !msg.is_error,
              text: String(msg.result || ''),
              error: msg.is_error || msg.subtype !== 'success' ? String(msg.result || msg.subtype || 'Claude gagal') : undefined,
              durationSeconds: Number(msg.duration_ms || 0) / 1000,
              conversationId: String(msg.session_id || ''),
            }
          : null,
    };
  }

  const agyHome = ensureIsolatedAgyHome();
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: agyHome };
  for (const key of [
    'ANTIGRAVITY_CONVERSATION_ID',
    'ANTIGRAVITY_TRAJECTORY_ID',
    'ANTIGRAVITY_AGENT',
    'ANTIGRAVITY_SOURCE_METADATA',
    'ANTIGRAVITY_LS_ADDRESS',
    'ANTIGRAVITY_CSRF_TOKEN',
  ]) {
    delete env[key];
  }
  return {
    label: 'Antigravity',
    command: 'agy',
    args: [
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--model', model,
      '--disable-slash-commands',
      '--print=',
    ],
    cwd: agyHome,
    env,
    // agy stream-json hanya menerima blok teks
    vision: false,
    encode: (prompt) => JSON.stringify({ event: 'user', message: { content: prompt } }),
    parse: (msg) => {
      if (msg.event !== 'result') return null;
      const res = msg.result || {};
      return {
        ok: res.status === 'SUCCESS',
        text: String(res.response || ''),
        error: res.status === 'SUCCESS' ? undefined : String(res.error || 'Antigravity AI gagal memproses permintaan.'),
        durationSeconds: Number(res.duration_seconds || 0),
        conversationId: String(res.conversation_id || ''),
      };
    },
  };
}

class WarmAgyWorker {
  model: string;
  child: ChildProcessWithoutNullStreams | null;
  buffer: string;
  turns: number;
  busy: boolean;
  readyPromise: Promise<unknown> | null;
  pendingTurn: PendingTurn | null;
  queue: Promise<unknown>;

  spec: CliSpec;

  constructor(model: string) {
    this.model = model;
    this.spec = cliSpecFor(model);
    this.child = null;
    this.buffer = '';
    this.turns = 0;
    this.busy = false;
    this.readyPromise = null;
    this.pendingTurn = null;
    this.queue = Promise.resolve();
  }

  _spawn(): void {
    const spec = this.spec;
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child = child;
    this.buffer = '';
    this.turns = 0;

    // Buffer & event milik proses ini saja: proses lama yang sedang dimatikan
    // tidak boleh menjawab / membatalkan pertanyaan yang sedang ditangani proses baru
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      if (this.child !== child) return;
      buffer += chunk.toString('utf-8');
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        this._handleLine(line);
      }
    });

    child.stderr.on('data', () => {
      // Diagnostics ignored unless process exits with error
    });

    child.on('close', (code) => {
      if (this.child !== child) return; // proses lama yang sudah diganti
      this.child = null;
      if (this.pendingTurn) {
        const pending = this.pendingTurn;
        this.pendingTurn = null;
        clearTimeout(pending.timer);
        pending.reject(new Error(`${this.spec.label} berhenti tak terduga (code ${code}).`));
      }
    });

    child.on('error', (err) => {
      if (this.child !== child) return;
      if (this.pendingTurn) {
        const pending = this.pendingTurn;
        this.pendingTurn = null;
        clearTimeout(pending.timer);
        pending.reject(err);
      }
    });
  }

  _handleLine(line: string): void {
    let parsed: Record<string, any>;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }

    const res = this.spec.parse(parsed);
    if (res && this.pendingTurn) {
      const pending = this.pendingTurn;
      this.pendingTurn = null;
      clearTimeout(pending.timer);
      if (!res.ok) {
        pending.reject(new Error(res.error || 'AI gagal memproses permintaan.'));
        return;
      }
      this.turns += 1;
      pending.resolve({
        rawResponse: res.text,
        conversationId: res.conversationId,
        durationSeconds: res.durationSeconds,
      });
    }
  }

  _sendTurnRaw(prompt: string, timeoutMs = 45000, images?: AiImage[]): Promise<TurnResult> {
    if (!this.child || this.child.killed) {
      this._spawn();
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingTurn) {
          this.pendingTurn = null;
        }
        this.reset();
        reject(new Error(`${this.spec.label} timeout melebihi batas waktu.`));
      }, timeoutMs);

      this.pendingTurn = { resolve, reject, timer };
      const payload = this.spec.encode(prompt, images) + '\n';
      this.child?.stdin.write(payload);
    });
  }

  reset(): void {
    if (this.child && !this.child.killed) {
      try {
        this.child.stdin.end();
        this.child.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
    this.child = null;
    this.turns = 0;
  }

  prewarm() {
    if (this.readyPromise || this.child) return this.readyPromise;
    this.readyPromise = this.runTurn(
      'Jawab tanpa memanggil tool apapun. Balas tepat satu kata JSON: {"ready":true}',
      30000,
      undefined,
      { warmup: true }
    ).catch(() => {
      // Ignore prewarm errors; next real call will spawn cleanly
    });
    return this.readyPromise;
  }

  /** Siap dipakai tanpa antre: proses hidup, tidak sedang memproses turn */
  isIdleWarm(): boolean {
    return Boolean(this.child) && !this.busy && !this.pendingTurn;
  }

  runTurn(
    prompt: string,
    timeoutMs = 45000,
    images?: AiImage[],
    { warmup = false }: { warmup?: boolean } = {}
  ): Promise<TurnResult> {
    const task = this.queue.then(async () => {
      this.busy = true;
      try {
      const result = await this._sendTurnRaw(prompt, timeoutMs, images);
      if (!warmup && (FRESH_SESSION_PER_TURN || this.turns >= MAX_TURNS_PER_WORKER)) {
        this.reset();
        setTimeout(() => {
          this.readyPromise = null;
          this.prewarm();
        }, 50);
      }
      return result;
      } finally {
        this.busy = false;
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }
}

const workerPool = new Map<string, WarmAgyWorker[]>();

const poolLastUsed = new Map<string, number>();
/** Model tutor yang tetap hangat sekaligus; sisanya dimatikan supaya proses agy tidak menumpuk */
const MAX_WARM_TUTOR_MODELS = 3;

function getPool(model: string, key = model, size = POOL_SIZE): WarmAgyWorker[] {
  if (!workerPool.has(key)) {
    workerPool.set(
      key,
      Array.from({ length: size }, () => new WarmAgyWorker(model))
    );
    const tutorKeys = [...workerPool.keys()].filter((k) => !k.endsWith('#gen') && k !== key);
    if (tutorKeys.length >= MAX_WARM_TUTOR_MODELS) {
      const oldest = tutorKeys
        .filter((k) => workerPool.get(k)!.every((w) => !w.busy && !w.pendingTurn))
        .sort((a, b) => (poolLastUsed.get(a) || 0) - (poolLastUsed.get(b) || 0))[0];
      if (oldest) {
        workerPool.get(oldest)!.forEach((w) => w.reset());
        workerPool.delete(oldest);
        poolLastUsed.delete(oldest);
      }
    }
  }
  poolLastUsed.set(key, Date.now());
  return workerPool.get(key)!;
}

// Generate materi/soal punya worker sendiri supaya tidak menghambat tutor
const GENERATOR_MODEL = process.env.AGY_GENERATOR_MODEL;

/**
 * Satu-satunya pintu ke penyedia AI untuk generate konten.
 * Nanti cukup ganti isi fungsi ini (mis. Gemini API) saat deploy.
 */
export async function runAiJsonPrompt(prompt: string, timeoutMs = 120000): Promise<Record<string, any> | null> {
  const result = await runWithModelFallback(
    (model) => getPool(model, `${model}#gen`, 1)[0],
    prompt,
    timeoutMs,
    GENERATOR_MODEL,
    undefined,
    'generate'
  );
  return extractJsonObject(result.rawResponse);
}

/** Pilih worker hangat yang menganggur; kalau semua sibuk, yang antreannya paling pendek */
function getWorker(model = DEFAULT_MODEL): WarmAgyWorker {
  const pool = getPool(model);
  const idle = pool.find((w) => w.isIdleWarm());
  if (idle) return idle;
  const free = pool.find((w) => !w.busy && !w.pendingTurn);
  return free || pool[0];
}

/** JSON untuk permintaan yang ditunggu siswa: pakai worker tutor, bukan worker pembuat stok soal yang bisa sibuk lama. */
export async function runInteractiveJson(prompt: string, purpose: string, timeoutMs = 90000): Promise<Record<string, any> | null> {
  const result = await runWithModelFallback((m) => getWorker(m), prompt, timeoutMs, tutorModelContext.getStore(), undefined, purpose);
  return extractJsonObject(result.rawResponse);
}

export function prewarmAntigravityWorker(model = DEFAULT_MODEL): Promise<unknown> | null {
  return Promise.all(getPool(model).map((w) => w.prewarm()));
}

function extractJsonObject(text: unknown): Record<string, any> | null {
  const raw = String(text || '').trim();
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    // Try fenced code block or first {...} block
  }

  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Continue to brace match
    }
  }

  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }
  return null;
}

export { findLessonAndQuestion };

function summarizeFormulas(lesson: Lesson): string {
  return (lesson.formulas || [])
    .map((f) => {
      const blocks = (f.blocks || []).map((b) => b.text).join(' + ');
      const ex = (f.examples || [])
        .slice(0, 2)
        .map((e) => `"${e.en}" (${e.id})`)
        .join('; ');
      return `- ${f.label}: [${blocks}] | Contoh: ${ex}`;
    })
    .join('\n');
}

function summarizeHistory(chatHistory: AiThreadMessage[]): string {
  if (!Array.isArray(chatHistory) || chatHistory.length === 0) return 'Belum ada.';
  return chatHistory
    .slice(-6)
    .map((item) => {
      const who = item.role === 'user' ? 'Siswa' : 'Guru AI';
      const content = String(item.text || '').replace(/\s+/g, ' ').slice(0, 360);
      return `${who}: ${content}`;
    })
    .join('\n');
}

let handbookCache: { at: number; entries: HandbookEntry[] } | null = null;

/**
 * Grounding: ambil entri Buku Saku yang paling relevan dengan soal & pertanyaan siswa,
 * supaya penjelasan tutor mengikuti materi aplikasi (bukan versi karangan model).
 */
export function retrieveHandbookEntries(lesson: Lesson, question: Question, userText = '', k = 3): HandbookEntry[] {
  if (!handbookCache || Date.now() - handbookCache.at > 5 * 60_000) {
    try {
      handbookCache = { at: Date.now(), entries: getHandbookFromDb() };
    } catch {
      return [];
    }
  }
  const words = (t: string) =>
    String(t || '')
      .toLowerCase()
      .replace(/[^a-z' ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1);
  // Kata Indonesia yang terlalu umum (alias seperti "itu", "ini") membuat pencocokan berisik
  const STOP = new Set(['itu', 'ini', 'yang', 'dan', 'di', 'ke', 'apa', 'kapan', 'aku', 'saya', 'ada', 'dari', 'pakai', 'dipakai', 'soal']);
  const asked = new Set(words(userText).filter((w) => !STOP.has(w)));
  const inQuestion = new Set(
    words([question.prompt, question.template, ...(question.acceptedAnswers || []), ...(question.options || [])].join(' '))
  );
  const scored = handbookCache.entries.map((e) => {
    const keys = [e.keyword, ...(e.aliases || [])].map((x) => x.toLowerCase().trim()).filter(Boolean);
    let score = 0;
    for (const key of keys) {
      const parts = key.split(/\s+/);
      const hit = (set: Set<string>) => parts.every((p) => set.has(p));
      if (hit(asked)) score += 6; // kata yang ditanyakan siswa paling penting
      if (hit(inQuestion)) score += 3;
    }
    if (e.lessonId === lesson.id) score += 1;
    return { e, score };
  });
  return scored
    .filter((x) => x.score >= 4) // ditanyakan siswa, atau ada di soal + dari pertemuan ini
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.e);
}

function formatHandbookReference(entries: HandbookEntry[]): string {
  return entries
    .map(
      (e) =>
        `- ${e.keyword} = ${e.meaningId}. Rumus: ${e.quickFormula}. ${e.simpleExplain}` +
        (e.trapNote ? ` Awas: ${e.trapNote}` : '') +
        (e.examples?.[0] ? ` Contoh: ${e.examples[0].en} (${e.examples[0].id})` : '')
    )
    .join('\n');
}

function buildBaseContext({
  lesson,
  question,
  currentAnswer = '',
  chatHistory = [],
  memory = '',
  userText = '',
}: {
  lesson: Lesson;
  question: Question;
  currentAnswer?: string;
  chatHistory?: AiThreadMessage[];
  memory?: string;
  userText?: string;
}): string {
  const reference = formatHandbookReference(retrieveHandbookEntries(lesson, question, userText));
  const acceptedText =
    Array.isArray(question.acceptedAnswers) && question.acceptedAnswers.length > 0
      ? question.acceptedAnswers.join(' | ')
      : '(Latihan bebas sesuai kata kunci pola)';
  const keywordsText =
    Array.isArray(question.requiredKeywords) && question.requiredKeywords.length > 0
      ? question.requiredKeywords.join(', ')
      : '-';

  return [
    `PERTEMUAN AKTIF: ${lesson.title}`,
    `TUJUAN: ${lesson.goal}`,
    `ATURAN INTI: ${lesson.goldenRule}`,
    `RUMUS PERTEMUAN:\n${summarizeFormulas(lesson)}`,
    '',
    `SOAL AKTIF (${question.id}, tipe: ${question.type}):`,
    question.caseTitle ? `- Konteks Kasus: ${question.caseTitle}` : '',
    `- Pertanyaan/Prompt: ${question.prompt}`,
    `- Instruksi: ${question.instruction}`,
    question.template ? `- Template: ${question.template}` : '',
    question.options ? `- Pilihan: ${question.options.join(', ')}` : '',
    `- Petunjuk: ${question.hint}`,
    `- Jawaban Acuan / Pola: ${acceptedText}`,
    `- Kata Kunci Pola (jika latihan bebas): ${keywordsText}`,
    `- Penjelasan Singkat: ${question.explanation}`,
    `- Jawaban siswa saat ini: ${currentAnswer ? `"${currentAnswer}"` : '(belum diisi)'}`,
    '',
    `RIWAYAT DISKUSI SOAL INI:\n${summarizeHistory(chatHistory)}`,
    reference
      ? `\nREFERENSI BUKU SAKU APLIKASI (pakai istilah & aturan ini; jangan bertentangan dengannya):\n${reference}`
      : '',
    memory
      ? `\nMEMORI BELAJAR SISWA (dari aplikasi, data nyata):\n${memory}\n` +
        'Pakai memori ini untuk memahami maksud permintaan yang singkat atau lanjutan ' +
        '(misal "lagi", "yang lebih susah", "nomor 2 kenapa?", "kayak tadi") dan untuk menyesuaikan penjelasan ' +
        'dengan kesalahan yang sering dibuat siswa. Jangan menyebut kata "memori" ke siswa.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const STRICT_RULES = [
  'ATURAN KETAT:',
  '1. JANGAN memanggil tool, membaca file, atau menjalankan perintah apapun. Jawab langsung hanya dari konteks di atas.',
  '2. Utamakan SOAL AKTIF dan materi pertemuan di atas. Pertanyaan umum tentang bahasa Inggris (arti kata, kapan sebuah kata dipakai, kata yang mirip, grammar) TETAP BOLEH dijawab walau tidak ada di soal ini, karena siswa sedang belajar bahasa Inggris.',
  '3. Hanya jika pertanyaannya BUKAN tentang belajar bahasa Inggris (misalnya topik umum, query database proyek lain, berita, resep), set inScope=false dan tolak dengan sopan dalam 1-2 kalimat lalu ajak kembali ke soal ini.',
  '4. Gunakan Bahasa Indonesia yang ramah, ringkas, dan jelas untuk programmer pemula.',
  '5. Kembalikan HANYA 1 objek JSON valid (tanpa teks pengantar atau penutup di luar JSON).',
].join('\n');

export function isVocabularyOrVerbRequest(userText = ''): boolean {
  return /(kata\s*-?\s*kata\s*kerja|kata\s*kerja|pilihan\s*kata|kosakata|daftar\s*kata|\bverbs?\b|vocabulary|\bvocab\b|kata\s*sifat|kata\s*benda)/i.test(
    String(userText || '')
  );
}

/**
 * Pertanyaan tentang satu kata: "happier itu dipakai kapan", "arti kata deploy",
 * "kata lain yang mirip seperti happier", "sinonim fast".
 */
export function isWordUsageQuestion(userText = ''): boolean {
  const t = String(userText || '').toLowerCase();
  // Kata Indonesia sebelum "dipakai/artinya" bukan kata yang ditanyakan ("pola ini dipakai ...")
  const NOT_A_WORD = new Set([
    'ini', 'itu', 'pola', 'rumus', 'kalimat', 'soal', 'yang', 'mana', 'tersebut', 'apa', 'kapan',
    'bisa', 'harus', 'akan', 'sering', 'biasanya', 'boleh', 'kata', 'jawaban', 'contoh', 'nya',
  ]);
  const usage = t.match(/\b([a-z][a-z'-]*)\s+(itu\s+)?(di\s*gunakan|digunakan|di\s*pakai|dipakai|artinya|maksudnya|apa\s*artinya)\b/);
  return (
    Boolean(usage && !NOT_A_WORD.has(usage[1])) ||
    /\b(arti|makna|pengertian)\s+(dari\s+)?(kata\s+)?["']?[a-z]/.test(t) ||
    /\b(kata|contoh|kondisi)\s+(-?\s*(kata|kondisi)\s+)?(lain(nya)?\s+)?(yang\s+)?(sama|mirip|serupa)\s+(seperti|dengan|kayak)\b/.test(t) ||
    /\b(sinonim|antonim|lawan\s*kata|persamaan\s*kata)\b/.test(t)
  );
}

/** Latihan menulis kalimat utuh (bukan isi titik): "buat kalimat panjang", "terjemahkan" */
export function isSentencePracticeRequest(userText = ''): boolean {
  return /((membuat|buat|bikin|menyusun|susun|menulis|tulis)\s+(\d+\s+)?kalimat|kalimat\s+(panjang|lengkap|utuh|sendiri)|terjemah|translate)/i.test(
    String(userText || '')
  );
}

/** "jelaskan saja", "penjelasan doang", "tanpa contoh" → jawab berupa penjelasan, tanpa kartu contoh */
export function isExplanationOnlyRequest(userText = ''): boolean {
  return /(jelas(kan|in)\s*(saja|aja|doang|dah)|penjelasan(nya)?\s*(saja|aja|doang)|tanpa\s*contoh|(ga|gak|nggak|ngga|tidak|tak)\s*(usah|perlu)\s*(kasih\s*)?contoh|(hanya|cuma|cukup)\s*(penjelasan|dijelaskan|jelaskan))/i.test(
    String(userText || '')
  );
}

export type PracticeKind = 'mcq' | 'lego' | 'blank' | 'sentence' | 'challenge';

/**
 * Tipe latihan yang diminta. Kalau siswa tidak menyebut tipe, ikuti tipe soal yang sedang dibuka
 * (permintaan "kasih 5 soal" di soal Susun Kata → 5 soal susun kata).
 */
export function detectPracticeKind(userText = '', questionType = 'mcq'): PracticeKind | 'mixed' {
  const t = String(userText || '').toLowerCase();
  if (/(campur|semua\s*(tipe|jenis|model)|berbagai\s*(tipe|jenis)|variasi\s*(tipe|jenis|soal)|macam-?macam)/.test(t)) return 'mixed';
  if (/(pilihan\s*ganda|\bpg\b|multiple\s*choice|\babc\b)/.test(t)) return 'mcq';
  if (/(susun|balok|acak\s*kata|urutkan|\blego\b)/.test(t)) return 'lego';
  if (/(isi\s*titik|isian\s*singkat|melengkapi|lengkapi|rumpang|titik-titik)/.test(t)) return 'blank';
  if (/(esai|essay|karangan|latihan\s*bebas|bebas|buat\s*kalimat\s*sendiri|kalimat\s*sendiri)/.test(t)) return 'challenge';
  if (isSentencePracticeRequest(t)) return 'sentence';
  const byType: Record<string, PracticeKind> = { mcq: 'mcq', lego: 'lego', typing: 'sentence', challenge: 'challenge' };
  return byType[questionType] || 'blank';
}

const PRACTICE_SCHEMAS: Record<PracticeKind, string> = {
  mcq: `{"kind":"mcq","context":"Situasi","en":"kalimat Inggris dengan tepat satu ___","id":"arti Indonesia kalimat utuh","options":["3 pilihan berbeda"],"answer":"pilihan yang benar (persis salah satu options)","hint":"petunjuk tanpa menyebut jawaban"}`,
  lego: `{"kind":"lego","context":"Situasi","id":"kalimat Indonesia yang harus disusun","answer":"kalimat Inggris benar huruf kecil tanpa tanda baca, 4-9 kata","hint":"pola urutan tanpa menyalin jawaban"}`,
  blank: `{"kind":"blank","context":"Situasi","en":"kalimat Inggris dengan tepat satu ___","id":"arti Indonesia kalimat utuh","answer":"isi yang benar untuk ___","acceptedAnswers":["isian lain yang juga benar, boleh []"],"hint":"petunjuk tanpa menyebut jawaban"}`,
  sentence: `{"kind":"sentence","context":"Situasi","id":"kalimat Indonesia yang harus ditulis dalam bahasa Inggris","answer":"1 kalimat Inggris acuan yang natural","acceptedAnswers":["1-3 variasi benar lain, huruf kecil"],"hint":"pola, mis. Siapa + kata kerja + apa + kapan"}`,
  challenge: `{"kind":"challenge","context":"Situasi","id":"tugas menulis bebas dalam bahasa Indonesia, mis. Ceritakan 1 bug yang kamu perbaiki kemarin","requiredKeywords":["2-6 kata kunci pola, huruf kecil"],"answer":"1 contoh jawaban yang baik","hint":"pola yang harus dipakai"}`,
};

const PRACTICE_LABELS: Record<PracticeKind, string> = {
  mcq: 'PILIHAN GANDA (siswa memilih 1 dari 3 pilihan untuk mengisi ___)',
  lego: 'SUSUN KATA (siswa menyusun balok kata menjadi kalimat; balok dibuat aplikasi dari "answer")',
  blank: 'ISI TITIK (siswa mengetik isian untuk ___)',
  sentence: 'TULIS KALIMAT UTUH (siswa menerjemahkan kalimat Indonesia ke bahasa Inggris)',
  challenge: 'LATIHAN BEBAS / ESAI PENDEK (siswa menulis kalimat sendiri memakai pola)',
};

function buildPracticeTask(kind: PracticeKind | 'mixed', userQuestion: string, count: number): string {
  const kinds: PracticeKind[] = kind === 'mixed' ? ['mcq', 'lego', 'blank', 'sentence', 'challenge'] : [kind];
  const typeLine =
    kind === 'mixed'
      ? `Campur tipe soal secara berurutan (mcq, lego, blank, sentence, challenge, lalu ulangi) sampai TEPAT ${count} soal.`
      : `Semua ${count} soal bertipe ${PRACTICE_LABELS[kind]}.`;
  return [
    'TUGAS MEMBUAT LATIHAN SOAL INTERAKTIF:',
    `Siswa meminta: "${userQuestion}"`,
    '',
    'Siswa akan MENJAWAB sendiri di aplikasi, jadi JANGAN tulis jawaban di reply, hint, atau kalimat yang terlihat siswa.',
    typeLine,
    'Soal mirip dengan soal aktif (pola & topik sama), BERBEDA satu sama lain, dari mudah ke sulit.',
    '',
    'Tugas:',
    '- reply: 1-2 kalimat pengantar (aturan yang dilatih), tanpa membocorkan jawaban.',
    `- examples: TEPAT ${count} item. Bentuk tiap tipe:`,
    ...kinds.map((k) => `  - ${k}: ${PRACTICE_SCHEMAS[k]}`),
    '- SETIAP item WAJIB juga punya penjelasan yang sudah disiapkan (siswa langsung melihatnya setelah menjawab, tanpa menunggu AI):',
    '  "explainCorrect": 1-2 kalimat Indonesia kenapa jawaban benar itu tepat (aturan + alasan),',
    '  "explainWrong": 1-2 kalimat Indonesia kesalahan yang paling mungkin dan cara benarnya,',
    '  "tip": 1 kalimat cara mengingat aturannya.',
    '  Khusus mcq tambahkan "optionNotes": {"pilihan salah": "kenapa pilihan ini salah, 1 kalimat"} untuk setiap pilihan yang salah.',
    '- Jika di luar topik, set inScope=false, tolak sopan, examples=[].',
    '- Kembalikan JSON persis dengan key: {"inScope":true,"reply":"pengantar","examples":[...]}',
  ].join('\n');
}

/** Rapikan item latihan dari AI supaya selalu bisa dikerjakan di UI */
/** Teks yang terlihat sebelum menjawab tidak boleh memuat jawaban (≥ 3 kata, abaikan kapital/tanda baca) */
function leaksAnswer(visible: unknown, answer: unknown): boolean {
  const norm = (t: unknown) =>
    String(t || '').toLowerCase().replace(/[\u2019']/g, '').replace(/[.,!?;:"()\-]/g, ' ').replace(/\s+/g, ' ').trim();
  const a = norm(answer);
  return a.split(' ').length >= 3 && norm(visible).includes(a);
}

/** Guardrail: buang petunjuk yang membocorkan jawaban, tolak soal yang tidak bisa dikerjakan */
export function guardPracticeItem(ex: AiThreadExample): AiThreadExample | null {
  if (ex.kind === 'blank' && !/_{2,}/.test(ex.en)) return null;
  const answers = [ex.answer, ...(ex.acceptedAnswers || [])];
  const safe = { ...ex };
  if (answers.some((a) => leaksAnswer(safe.hint, a))) safe.hint = undefined;
  // Kalimat Indonesia / tugas yang terlihat tidak boleh berisi jawaban Inggrisnya
  if ((ex.kind === 'sentence' || ex.kind === 'lego') && answers.some((a) => leaksAnswer(ex.id, a))) return null;
  return safe;
}

function fixPracticeItem(ex: AiThreadExample): AiThreadExample | null {
  const guarded = guardPracticeItem(ex);
  if (!guarded) return null;
  ex = guarded;
  if (ex.kind === 'mcq') {
    const opts = Array.from(new Set((ex.options || []).map((o) => o.trim()).filter(Boolean)));
    if (!ex.answer || !/_{2,}/.test(ex.en)) return null;
    if (!opts.some((o) => sameIgnoringCaseAndPunctuation(o, ex.answer))) opts.push(ex.answer);
    if (opts.length < 2) return null;
    return { ...ex, options: opts.slice(0, 4) };
  }
  if (ex.kind === 'lego') {
    const words = String(ex.answer || '')
      .replace(/[.,!?;:"]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => (w === 'i' ? 'I' : w)); // kunci huruf kecil, tapi "I" selalu kapital
    if (words.length < 3) return null;
    // Balok selalu dibuat dari kunci (diacak), jadi pasti bisa membentuk jawaban
    const shuffled = [...words];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (shuffled.join(' ') === words.join(' ')) shuffled.push(shuffled.shift()!);
    return { ...ex, en: ex.answer || ex.en, words: shuffled };
  }
  if (ex.kind === 'challenge') {
    return { ...ex, en: ex.en || ex.answer || ex.id || 'Latihan bebas' };
  }
  return ex;
}

const PRACTICE_NOUN = '(soal|soal-soal|latihan|pertanyaan|kuis|quiz|quiz|tes|test|ujian|exercise|exercises|questions?)';
const PRACTICE_VERB =
  '(berikan|berikanlah|beri|kasih|kasi|kasihkan|buatkan|buatin|buat|bikinin|bikin|bikinkan|minta|mau|pengen|pengin|ingin|tambah|tambahin|tambahkan|generate|create|give|make|siapkan|sediakan|coba|cobain|carikan|kirim|kirimin)';
const PRACTICE_SIMILAR = '(serupa|mirip|sejenis|semacam|sama|kayak|kaya|seperti|similar|like\\s+this|lagi|lainnya|baru|tambahan|again|more)';

/**
 * Siswa minta soal untuk dikerjakan sendiri, dalam banyak gaya bahasa:
 * "buatkan soal yang serupa 5", "soal seperti ini lagi dong 3", "latih aku lagi", "ujiin aku", "5 soal lagi".
 * Pertanyaan tentang soal aktif ("kenapa soal ini pakai is", "di soal 5 artinya apa") TIDAK termasuk.
 */
export function isPracticeRequest(userText = ''): boolean {
  const t = String(userText || '').toLowerCase().replace(/\s+/g, ' ');
  const noun = new RegExp(`\\b${PRACTICE_NOUN}\\b`);
  if (!noun.test(t) && !/\b(latih|melatih|uji|ujiin|ujikan|tes|test|testing|kuis|quiz)\s*(aku|saya|gw|gue|gua|aja|lagi|dong|ya)\b/.test(t)) {
    return /\b(latih|ujiin)\b/.test(t);
  }
  // Bertanya tentang soal aktif, bukan minta soal baru
  if (/\b(kenapa|mengapa|apa\s+arti|artinya|maksud(nya)?|jawaban(nya)?|kok|gimana\s+cara\s+jawab|bagaimana\s+menjawab)\b/.test(t) &&
      !new RegExp(`\\b${PRACTICE_VERB}\\b[^.?!]{0,30}\\b${PRACTICE_NOUN}\\b`).test(t)) {
    return false;
  }
  if (/\b(latih|melatih|uji|ujiin|ujikan|tes|test|kuis|quiz)\s*(aku|saya|gw|gue|gua)\b/.test(t)) return true;
  if (/\b(ujiin|latihin)\b/.test(t)) return true;
  if (new RegExp(`\\d+\\s*(buah\\s+|biji\\s+)?${PRACTICE_NOUN}`).test(t)) return true; // "5 soal", "10 latihan"
  if (new RegExp(`\\b${PRACTICE_VERB}\\b[^.?!]{0,40}\\b${PRACTICE_NOUN}\\b`).test(t)) return true; // "buatkan ... soal"
  if (new RegExp(`\\b${PRACTICE_NOUN}\\b[^.?!]{0,30}\\b${PRACTICE_SIMILAR}\\b`).test(t)) return true; // "soal yang mirip", "soal lagi"
  if (/\b(latihan\s*soal|ngerjain\s+soal|mengerjakan\s+soal|jawab\s+soal|kerjain\s+soal)\b/.test(t)) return true;
  if (/\b(aku|saya)\s*(mau|ingin|pengen)?\s*(jawab|coba\s*jawab|latihan)\b/.test(t)) return true;
  return false;
}

/**
 * Permintaan lanjutan yang singkat dan bergantung pada permintaan sebelumnya:
 * "lagi dong", "5 lagi", "yang lebih susah", "lanjut", "sekali lagi", "kayak tadi tapi pilihan ganda".
 */
export function isFollowUpRequest(userText = ''): boolean {
  const t = String(userText || '').toLowerCase().trim();
  if (!t || t.split(/\s+/).length > 9) return false;
  return /^(lagi|lanjut|lanjutkan|terus|next|more|again|sekali\s*lagi|tambah(in|kan)?|ulang(i|in)?)\b|\b(lagi\s*(dong|ya|deh|aja|please)?|lebih\s+(susah|sulit|gampang|mudah|panjang|pendek|banyak|sedikit|menantang)|kayak\s+tadi|seperti\s+tadi|yang\s+tadi|sama\s+kayak\s+sebelumnya|versi\s+lain|yang\s+lain)\b/.test(
    t
  );
}

export function detectResponseFormat(
  userText = '',
  explicitFormat: AiResponseFormat = 'auto'
): Exclude<AiResponseFormat, 'auto'> {
  if (explicitFormat && explicitFormat !== 'auto') {
    return explicitFormat;
  }

  const text = String(userText || '').trim();
  if (isExplanationOnlyRequest(text)) {
    return 'explanation';
  }
  // Minta soal untuk dijawab sendiri → latihan interaktif (cek sebelum format lain)
  if (isPracticeRequest(text)) {
    return 'practice';
  }
  if (isWordUsageQuestion(text)) {
    return 'vocab_list';
  }
  if (
    /\b(dialog|percakapan|conversation|roleplay|chat\s*sama|ngobrol|tanya\s*jawab\s*di\s*(slack|standup|meeting|wawancara|interview)|skenario\s*obrolan)\b/i.test(
      text
    )
  ) {
    return 'mini_dialog';
  }

  if (
    /(kesalahan\s*(umum|sering|pemula)|jebakan|kenapa\s*salah|salahnya\s*(dimana|di\s*mana|apa)|jangan\s*(pakai|lupa|gunakan)|common\s*mistake|sering\s*(salah|keliru)|anti\s*salah|salah\s*vs\s*benar)/i.test(
      text
    )
  ) {
    return 'common_mistakes';
  }

  if (
    /(bedanya|perbedaan|perbandingan|bandingkan|bedain|dibanding|\bvs\b|versus|mana\s*yang\s*benar|kapan\s*pakai\s+[\w/]+\s+(dan|atau)\s+[\w/]+)/i.test(
      text
    )
  ) {
    return 'comparison';
  }

  if (isVocabularyOrVerbRequest(text)) {
    return 'vocab_list';
  }

  if (
    /(case\s*nyata|real\s*case|situasi\s*(nyata|kerja|asli|sehari)|kapan\s*(dipakai|pakai|digunakan)|contoh\s*(penggunaan|pake|pakai|kalimat|variasi|kasus)|sample|samplate|beberapa\s*contoh|kasih\s*contoh|buatkan\s*contoh|beri(?:kan)?\s*(?:\d+\s*)?contoh)/i.test(
      text
    )
  ) {
    return 'real_cases';
  }

  return 'explanation';
}

export function detectContextStyle(
  userText = '',
  explicitContext: AiContextStyle = 'auto'
): AiContextStyle {
  if (explicitContext === 'coding' || explicitContext === 'daily') {
    return explicitContext;
  }
  const text = String(userText || '').toLowerCase();
  if (/(sekolah|kelas|guru|murid|siswa|teman\s*sekolah|di\s*rumah|sehari-hari|keluarga|harian)/.test(text)) {
    return 'daily';
  }
  if (
    /(koding|coding|programmer|developer|bug|error|api|database|git|github|docker|server|deploy|standup|slack|pull\s*request|\bpr\b|frontend|backend|query|code\s*review|kerja\s*it)/.test(
      text
    )
  ) {
    return 'coding';
  }
  return 'auto';
}

export function detectRequestedExampleCount(
  userText = '',
  explicitCount: number | null = null,
  format: Exclude<AiResponseFormat, 'auto'> = 'explanation'
): number {
  if (explicitCount !== null && explicitCount !== undefined) {
    const numExplicit = Number(explicitCount);
    if (Number.isFinite(numExplicit)) {
      return Math.min(12, Math.max(1, Math.round(numExplicit)));
    }
  }

  const text = String(userText || '').toLowerCase();
  if (format === 'practice') {
    // "5 soal", "latihan 5", "soal ... dong 5"
    const WORDS: Record<string, number> = {
      satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10,
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    };
    const withDigits = text
      // "nomor 21", "soal ke-3", "no. 5" menunjuk soal tertentu, bukan jumlah
      .replace(/\b(nomor|no\.?|ke-?|soal\s+ke-?|soal\s+nomor|pertemuan|bagian)\s*\d+/gi, ' ')
      .replace(
      /\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi,
      (w) => String(WORDS[w.toLowerCase()])
    );
    const m =
      withDigits.match(/(\d+)\s*(?:buah\s+|biji\s+)?(?:soal|latihan|pertanyaan|kuis|quiz|tes|test|questions?|exercises?)/i) ||
      withDigits.match(/(\d+)\s+(?:\w+\s+){1,2}(?:soal|latihan|pertanyaan|questions?|exercises?)\b/i) ||
      withDigits.match(/(?:soal|latihan|pertanyaan|kuis|quiz|tes|test|questions?)[^\d]{0,40}?(\d+)/i) ||
      withDigits.match(/(?:sebanyak|sejumlah|total)\s*(\d+)/i) ||
      withDigits.match(/(\d+)\s*(?:lagi|more|again|biji|buah)\b/i);
    const n = m ? Number(m[1]) : 5;
    return Math.min(10, Math.max(1, Number.isFinite(n) ? n : 5));
  }
  const numMatch =
    text.match(
      /(\d+)\s*(?:contoh|sample|samplate|kalimat|variasi|example|case|kasus|kata\s*kerja|kata|verbs?|kosakata|kesalahan|jebakan|baris|poin|dialog|percakapan)/i
    ) ||
    text.match(
      /(?:contoh|sample|samplate|kalimat|example|case|kasus|kata\s*kerja|kata|verbs?|kosakata|kesalahan|jebakan)\s*(?:sebanyak|sejumlah)?\s*(\d+)/i
    );
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (Number.isFinite(n) && n >= 1) {
      return Math.min(12, Math.max(1, n));
    }
  }

  if (format === 'vocab_list') {
    return 6;
  }
  if (format === 'comparison') {
    // Perbandingan butuh beberapa aspek (peran, posisi, bentuk, pengaruh ke kata kerja, ...)
    return /(singkat|ringkas|cepat)/i.test(text) ? 4 : 6;
  }
  if (format === 'real_cases' || format === 'common_mistakes') {
    return /(beberapa|banyak|macam|daftar|lengkap)/i.test(text) ? 5 : 4;
  }
  if (format === 'mini_dialog') {
    return 4;
  }
  if (/(beberapa|banyak|daftar|macam|variasi|contoh-contoh|sample|samplate|berikan contoh|kasih contoh|buatkan contoh)/i.test(text)) {
    return 5;
  }

  return 1;
}

export function buildScopedQuestionPrompt({
  lesson,
  question,
  mode,
  userQuestion = '',
  sentence = '',
  currentAnswer = '',
  chatHistory = [],
  existingExamples = [],
  exampleContext = null,
  exampleCount = null,
  responseFormat = 'auto',
  contextStyle = 'auto',
  memory = '',
  followUpOf = '',
  followUpQuestionType = '',
}: {
  lesson: Lesson;
  question: Question;
  mode: string;
  userQuestion?: string;
  sentence?: string;
  currentAnswer?: string;
  chatHistory?: AiThreadMessage[];
  existingExamples?: string[];
  exampleContext?: { context?: string; en?: string; id?: string; reason?: string } | null;
  exampleCount?: number | null;
  responseFormat?: AiResponseFormat;
  contextStyle?: AiContextStyle;
  memory?: string;
  /** Permintaan siswa sebelumnya kalau yang sekarang hanya lanjutan ("lagi dong") */
  followUpOf?: string;
  /** Tipe soal tempat permintaan asli dibuat: lanjutan mewarisi jenis latihannya */
  followUpQuestionType?: string;
}): string {
  const contextBlock =
    buildBaseContext({ lesson, question, currentAnswer, chatHistory, memory, userText: userQuestion || sentence }) +
    (followUpOf
      ? `\n\nPERMINTAAN INI ADALAH LANJUTAN dari permintaan sebelumnya: "${followUpOf}". ` +
        'Ikuti jenis & format yang sama, buat isi yang BARU (jangan mengulang), dan terapkan perubahan yang diminta (misal lebih susah).'
      : '');
  const resolvedStyle = detectContextStyle(userQuestion || sentence, contextStyle);
  const styleInstruction =
    resolvedStyle === 'coding'
      ? 'Gaya Konteks: Utamakan situasi kerja IT, coding, standup, Slack tim, PR review, bug fixing.'
      : resolvedStyle === 'daily'
      ? 'Gaya Konteks: Utamakan situasi sekolah, rumah, kelas, perkenalan, dan aktivitas sehari-hari yang mudah dibayangkan pemula.'
      : 'Gaya Konteks: Campurkan situasi programmer pemula dan kehidupan sehari-hari agar natural.';

  if (mode === 'check_sentence') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS PENILAIAN 1 KALIMAT & PEMBUATAN CONTOH AI:\nSiswa membuat 1 kalimat:\n"${sentence}"\n\nTugas:\n- Nilai grammar, ejaan kata (typo seperti \"fullstuck\" -> \"full-stack\"), dan kesesuaian dengan pola pertemuan ini.\n- ABAIKAN SEPENUHNYA huruf kapital dan tanda baca (titik, koma, tanda tanya, tanda seru, apostrof). Contoh: \"i am ready\", \"I am ready.\", \"im ready\" vs \"I'm ready\" dinilai sama. Jangan sebut kapital/tanda baca di reply, why, atau correction.\n- verdict: \"BENAR\" (grammar & kata tepat; kapital/tanda baca tidak dihitung), \"HAMPIR_BENAR\" (grammar inti benar tapi ada salah ketik KATA atau kurang a/an/the), atau \"SALAH\" (ada kesalahan grammar inti seperti \"We is\", \"I am learn\", \"gooder\", \"am work on\", atau tidak nyambung).\n- passed: true jika \"BENAR\" atau \"HAMPIR_BENAR\", false jika \"SALAH\".\n- Kembalikan JSON persis dengan key:\n{"verdict":"BENAR|HAMPIR_BENAR|SALAH","passed":true,"reply":"...","correction":"...","why":"...","naturalTip":"...","realCases":[{"context":"...","en":"...","id":"...","reason":"..."}]}\n(realCases berisi TEPAT 3 contoh kasus nyata relevan; correction = "" jika kalimat siswa sudah sempurna).\n- correction WAJIB perbaikan MINIMAL: pakai kata-kata dan urutan siswa, ubah HANYA kata yang salah (jangan ganti kata yang sudah benar dengan sinonim, jangan tulis ulang kalimat). Gaya yang lebih natural taruh di naturalTip, bukan di correction.\n- reply: sebut tiap kesalahan dengan format "kata salah" -> "kata benar" beserta alasan singkat (salah ketik / grammar / kata kurang).`;
  }

  if (mode === 'generate_examples') {
    const count = detectRequestedExampleCount(userQuestion, exampleCount || 3, 'real_cases');
    const existingList =
      existingExamples.length > 0
        ? existingExamples.map((e, i) => `${i + 1}. "${e}"`).join('\n')
        : '(belum ada)';
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS MEMBUAT CONTOH KASUS NYATA BARU:\nContoh yang SUDAH ADA:\n${existingList}\n\nTugas:\n- Buat TEPAT ${count} contoh kalimat Bahasa Inggris BARU di kasus nyata yang memakai pola soal ini dan BERBEDA dari daftar di atas.\n- Kembalikan JSON persis dengan key:\n{"why":"2 kalimat ringkas tentang konsep jawaban soal ini","examples":[{"context":"Situasi nyata","en":"...","id":"...","reason":"Kapan & kenapa kalimat ini dipakai"}]}`;
  }

  if (mode === 'ask_example') {
    const ex = exampleContext || {};
    const targetCount = detectRequestedExampleCount(userQuestion, exampleCount, 'explanation');
    return `${contextBlock}\n\nCONTOH KALIMAT YANG DITANYAKAN SISWA:\n- Konteks: ${ex.context || '-'}\n- Kalimat Inggris: "${ex.en || ''}"\n- Arti Indonesia: "${ex.id || ''}"\n- Catatan: ${ex.reason || '-'}\n\n${STRICT_RULES}\n\nTUGAS MENJAWAB PERTANYAAN TENTANG CONTOH KALIMAT:\nSiswa bertanya tentang contoh di atas: "${userQuestion}"\n\nTugas:\n- Jawab fokus tentang contoh kalimat "${ex.en || ''}" (misal kenapa pakai "on", "with", "when", "in", "a/the", dll).\n- reply: tulis 1 penjelasan utuh di atas yang mencakup seluruh contoh di bawahnya.\n- miniExamples: buat TEPAT ${targetCount} contoh kalimat pembanding singkat (kosongkan [] jika inScope=false).\n- Jika di luar konteks belajar Bahasa Inggris untuk contoh/soal ini, set inScope=false dan tolak sopan.\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"2-4 kalimat penjelasan jelas","miniExamples":[{"en":"contoh pembanding singkat","id":"arti Indonesia"}]}`;
  }

  // Lanjutan singkat ("lagi dong"): baca maksud dari gabungan permintaan sebelumnya + sekarang
  const intentText = followUpOf ? `${followUpOf} ${userQuestion}` : userQuestion;
  const resolvedFormat = detectResponseFormat(intentText, responseFormat);

  if (resolvedFormat === 'explanation' && isExplanationOnlyRequest(userQuestion)) {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS PENJELASAN LENGKAP BERPOIN (CONTOH LANGSUNG DI TIAP POIN):\nSiswa bertanya: "${userQuestion}"\n\nSiswa ingin penjelasan yang LENGKAP dan runtut di dalam reply, bukan kartu contoh terpisah, jadi examples WAJIB [].\n\nTulis reply dalam markdown dengan bahasa Indonesia sederhana:\n- Kalimat pembuka 1 kalimat: aturan inti yang sedang dibahas.\n- Lalu poin bernomor. Kalau siswa bertanya "kasus apa lagi yang sama", jabarkan SEMUA kelompok kasus lain yang mengikuti aturan yang sama (usahakan 6-8 kelompok). Setiap poin WAJIB berformat:\n  **N. Nama kelompok** (kata kuncinya) — 1-2 kalimat: kapan dipakai dan kenapa ikut aturan ini.\n  - Contoh: *kalimat Inggris lengkap* (arti Indonesia)\n  - Contoh: *kalimat Inggris lengkap kedua* (arti Indonesia)\n- Hormati pengecualian siswa: kalau siswa bilang "selain X", JANGAN bahas X lagi.\n- Setelah semua poin, tambahkan bagian **Yang TIDAK memakai aturan ini** berisi 2-3 poin pembanding singkat beserta 1 contoh masing-masing (misal subjek jamak, I, you), supaya siswa tidak salah pakai.\n- Tutup dengan **Ringkasan:** 1 kalimat aturan umum.\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"penjelasan markdown lengkap","examples":[]}`;
  }
  const ownCount = /\d|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh/i.test(userQuestion);
  const targetCount = detectRequestedExampleCount(ownCount ? userQuestion : intentText, exampleCount, resolvedFormat);

  if (resolvedFormat === 'vocab_list' && isWordUsageQuestion(userQuestion)) {
    const wordCount = detectRequestedExampleCount(userQuestion, exampleCount, 'vocab_list');
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS MENJELASKAN KOSAKATA:\nSiswa bertanya tentang kata: "${userQuestion}"\n\nIni pertanyaan kosakata umum. Jawab walau kata itu tidak ada di soal aktif.\n\nTugas:\n- reply: jelaskan dengan bahasa Indonesia sederhana, pakai poin:\n  1. arti kata itu,\n  2. kapan dipakai (situasi nyata), \n  3. aturan/pola pembentukannya jika ada (misal happy → happier: kata sifat berakhiran -y jadi -ier untuk membandingkan, biasanya diikuti "than"),\n  4. 1 kesalahan umum pemula dengan kata ini.\n- examples: buat TEPAT ${wordCount} kata LAIN yang mengikuti pola atau kondisi yang SAMA (misal untuk happier: busier, easier, heavier, earlier), masing-masing:\n  {"en":"kata","id":"arti Indonesia","usage":"1 kalimat contoh pendek memakai kata itu","context":"kondisi/situasi kapan dipakai"}\n- Jika siswa juga meminta contoh kalimat untuk kata yang ditanyakan, sertakan 1-2 contoh di reply.\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"penjelasan berpoin","examples":[{"en":"busier","id":"lebih sibuk","usage":"I am busier this week than last week.","context":"Membandingkan kesibukan"}]}`;
  }

  if (resolvedFormat === 'vocab_list') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS DAFTAR KATA KERJA / KOSAKATA & ARTI INDONESIA:\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas:\n- reply: tulis SATU penjelasan menyeluruh di atas (2-4 kalimat) tentang kapan dan bagaimana memakai pilihan kata/kata kerja ini dalam pola soal aktif.\n- examples: buat TEPAT ${targetCount} pilihan kata relevan untuk soal ini:\n  {"en":"kata/frasa dasar (misal: fix)","id":"arti Bahasa Indonesia (misal: memperbaiki)","usage":"1 contoh kalimat pendek siap pakai (misal: I fix a bug.)","context":"Kategori/situasi singkat"}\n- Jika di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan di reply, dan set examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"penjelasan menyeluruh di atas","examples":[{"en":"kata","id":"arti Indonesia","usage":"contoh kalimat","context":"situasi"}]}`;
  }

  if (resolvedFormat === 'real_cases') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS CONTOH PENGGUNAAN & CASE NYATA:\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas WAJIB:\n- reply: tulis SATU penjelasan menyeluruh di atas (2-4 kalimat) yang merangkum aturan inti & variasi situasi nyata untuk semua contoh di bawah.\n- examples: buat TEPAT ${targetCount} kasus nyata yang BERBEDA satu sama lain. SETIAP item WAJIB memiliki:\n  - "context": label situasi dunia nyata spesifik (misal: "Daily Standup Pagi", "Chat Slack Saat Stuck", "Kenalan di Kelas Baru")\n  - "en": kalimat Bahasa Inggris natural sesuai pola\n  - "id": arti Bahasa Indonesia alami\n  - "reason": 1-2 kalimat menjelaskan KAPAN dan KENAPA kalimat ini dipakai di situasi nyata tersebut\n- Jika di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan, dan set examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"penjelasan menyeluruh di atas","examples":[{"context":"Situasi Nyata","en":"Kalimat Inggris","id":"Arti Indonesia","reason":"Kapan & kenapa dipakai di situasi ini"}]}`;
  }

  if (resolvedFormat === 'comparison') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS PERBANDINGAN POLA (X vs Y):\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas:\n- reply: 2-4 kalimat kesimpulan perbedaan inti, LALU baris "**Pengecualian penting:**" berisi 1-3 poin hal yang sering membingungkan (misal posisi berubah di kalimat tanya, bentuk yang sama di kedua sisi, kalimat am/is/are yang tidak punya object).\n- leftTitle & rightTitle: label singkat 2 hal yang dibandingkan (misal leftTitle="Subject", rightTitle="Object").\n- examples: buat TEPAT ${targetCount} baris perbandingan, tiap baris 1 aspek BERBEDA (misal peran, posisi, bentuk kata ganti, pengaruh ke kata kerja, wajib/tidak). Setiap baris:\n  {"aspect":"Nama aspek","left":"Aturan sisi kiri untuk aspek ini (singkat, jelas)","right":"Aturan sisi kanan untuk aspek ini","en":"1 kalimat contoh lengkap yang memperlihatkan aspek ini","id":"arti Indonesia yang tepat","labels":"tandai bagian kalimat contoh, format: \\"Subject: I · Object: the bug\\" (pakai leftTitle & rightTitle; tulis \\"tidak ada\\" bila salah satu memang tidak ada)","realCase":"1 kalimat situasi nyata kapan kalimat contoh itu diucapkan/ditulis (misal: Lapor ke lead saat daily standup)"}\n- Kalimat contoh pakai situasi nyata (kerja programmer atau sehari-hari), bukan kalimat buku pelajaran.\n- Jika di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan, examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"kesimpulan + pengecualian penting","leftTitle":"Sisi A","rightTitle":"Sisi B","examples":[{"aspect":"Peran","left":"Pelaku aksi","right":"Yang dikenai aksi","en":"I fix the bug.","id":"Saya memperbaiki bug itu.","labels":"Subject: I · Object: the bug","realCase":"Melapor progres ke lead saat daily standup"}]}`;
  }

  if (resolvedFormat === 'common_mistakes') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS KESALAHAN UMUM & PERBAIKAN (SALAH vs BENAR):\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas:\n- reply: tulis 1 ringkasan di atas (2-3 kalimat) tentang jebakan utama yang sering dilakukan pemula pada soal ini.\n- examples: buat TEPAT ${targetCount} pasangan Salah vs Benar:\n  {"context":"Nama Jebakan (misal: Dobel am + verb)","wrong":"Contoh kalimat SALAH yang sering ditulis pemula","right":"Kalimat BENAR perbaikannya","en":"Kalimat BENAR perbaikannya (sama dengan right)","id":"arti Bahasa Indonesia","reason":"Penjelasan singkat kenapa yang salah keliru"}\n- Jika di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan, examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"ringkasan kesalahan di atas","examples":[{"context":"Jebakan","wrong":"Kalimat salah","right":"Kalimat benar","en":"Kalimat benar","id":"Arti Indonesia","reason":"Alasan singkat"}]}`;
  }

  if (resolvedFormat === 'practice') {
    const kind = detectPracticeKind(intentText, (followUpOf && followUpQuestionType) || question.type);
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\n${buildPracticeTask(kind, userQuestion, targetCount)}`;
  }

  if (resolvedFormat === 'mini_dialog') {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS CONTOH DIALOG SINGKAT NYATA:\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas:\n- reply: jelaskan singkat situasi dialognya (1-2 kalimat) dan bagaimana pola soal ini muncul di percakapan nyata.\n- examples: buat TEPAT ${targetCount} baris dialog berurutan antara 2 peran (misal "Lead" dan "Kamu" atau "Teman" dan "Kamu"):\n  {"speaker":"Nama Peran","context":"Situasi dialog","en":"ucapan Bahasa Inggris singkat & natural","id":"arti Bahasa Indonesia"}\n- Jika di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan, examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"pengantar situasi dialog","examples":[{"speaker":"Peran","context":"Situasi","en":"Ucapan Inggris","id":"Arti Indonesia"}]}`;
  }

  if (targetCount > 1) {
    return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS TANYA JAWAB & DAFTAR CONTOH SOAL:\nSiswa bertanya/meminta: "${userQuestion}"\n\nTugas:\n- reply: tulis SATU penjelasan menyeluruh di atas (2-5 kalimat atau poin ringkas) yang MENCAKUP aturan & variasi penggunaan untuk SEMUA ${targetCount} contoh di bawah ini.\n- examples: buat TEPAT ${targetCount} contoh kalimat Bahasa Inggris yang berbeda, natural, dan relevan dengan soal/materi ini, lengkap dengan konteks situasi singkat.\n- Jika permintaan di luar topik soal/Bahasa Inggris ini, set inScope=false, tolak sopan di reply, dan set examples=[].\n- Kembalikan JSON persis dengan key:\n{"inScope":true,"reply":"penjelasan menyeluruh di atas yang mencakup semua contoh","examples":[{"context":"Situasi singkat","en":"kalimat Bahasa Inggris","id":"arti Bahasa Indonesia","reason":"alasan singkat"}]}`;
  }

  return `${contextBlock}\n${styleInstruction}\n\n${STRICT_RULES}\n\nTUGAS TANYA JAWAB SOAL:\nSiswa bertanya: "${userQuestion}"\n\nKembalikan JSON persis dengan key:\n{"inScope":true,"reply":"2-4 kalimat jawaban fokus pada soal ini (atau penolakan sopan jika di luar topik soal)","examples":[{"context":"Situasi singkat","en":"1 contoh kalimat kerja nyata relevan (kosongkan [] jika inScope=false)","id":"arti Indonesia","reason":"kapan dipakai"}]}`;
}

function normalizeCases(items: unknown, maxItems = 12): RealCaseExample[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is Record<string, any> => Boolean(item && item.en))
    .slice(0, maxItems)
    .map((item) => ({
      context: String(item.context || 'Case Nyata'),
      en: String(item.en || '').trim(),
      id: String(item.id || ''),
      reason: String(item.reason || ''),
      source: 'ai',
    }));
}

/** "I'm ready." dan "im ready" dianggap sama: huruf kecil, tanda baca & apostrof dibuang */
export function sameIgnoringCaseAndPunctuation(a: unknown, b: unknown): boolean {
  const norm = (t: unknown) =>
    String(t || '')
      .toLowerCase()
      .replace(/[\u2019']/g, '')
      .replace(/[.,!?;:"()\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return norm(a) !== '' && norm(a) === norm(b);
}

export function normalizeSimpleExamples(
  items: unknown,
  fallbackEn = '',
  fallbackId = '',
  maxItems = 12
): AiThreadExample[] {
  if (Array.isArray(items) && items.length > 0) {
    return items
      .filter(
        (item): item is Record<string, any> =>
          Boolean(item && (item.en || item.answer || item.id || item.right || item.left || item.aspect))
      )
      .slice(0, maxItems)
      .map((item) => {
        const rightStr = String(item.right || '').trim();
        const isSentence = item.kind === 'sentence';
        // Kalimat utuh / susun kata: "en" = jawaban acuan (disembunyikan di UI sampai diperiksa)
        const enStr = String(
          (isSentence || item.kind === 'lego' ? item.answer : item.en) || item.en || item.answer || rightStr || item.id || ''
        ).trim();
        return {
          en: enStr,
          id: String(item.id || '').trim() || undefined,
          usage: String(item.usage || '').trim() || undefined,
          context: String(item.context || '').trim() || undefined,
          reason: String(item.reason || '').trim() || undefined,
          wrong: String(item.wrong || '').trim() || undefined,
          right: rightStr || undefined,
          speaker: String(item.speaker || '').trim() || undefined,
          aspect: String(item.aspect || '').trim() || undefined,
          left: String(item.left || '').trim() || undefined,
          answer: String(item.answer || '').trim() || undefined,
          acceptedAnswers: Array.isArray(item.acceptedAnswers)
            ? item.acceptedAnswers.map((a: unknown) => String(a).trim()).filter(Boolean)
            : undefined,
          hint: String(item.hint || '').trim() || undefined,
          labels: String(item.labels || '').trim() || undefined,
          realCase: String(item.realCase || '').trim() || undefined,
          kind: ['mcq', 'lego', 'blank', 'sentence', 'challenge'].includes(item.kind)
            ? item.kind
            : isSentence
            ? 'sentence'
            : item.answer
            ? 'blank'
            : undefined,
          options: Array.isArray(item.options) ? item.options.map((o: unknown) => String(o).trim()).filter(Boolean) : undefined,
          words: Array.isArray(item.words) ? item.words.map((o: unknown) => String(o).trim()).filter(Boolean) : undefined,
          explainCorrect: String(item.explainCorrect || '').trim() || undefined,
          explainWrong: String(item.explainWrong || '').trim() || undefined,
          tip: String(item.tip || '').trim() || undefined,
          optionNotes:
            item.optionNotes && typeof item.optionNotes === 'object'
              ? Object.fromEntries(
                  Object.entries(item.optionNotes as Record<string, unknown>)
                    .map(([k, v]) => [String(k).trim(), String(v || '').trim()])
                    .filter(([k, v]) => k && v)
                )
              : undefined,
          requiredKeywords: Array.isArray(item.requiredKeywords)
            ? item.requiredKeywords.map((o: unknown) => String(o).trim().toLowerCase()).filter(Boolean)
            : undefined,
        };
      });
  }
  if (fallbackEn) {
    return [{ en: String(fallbackEn).trim(), id: String(fallbackId || '').trim() }];
  }
  return [];
}

export async function askAntigravityTutor({
  lessonId,
  questionId,
  mode = 'qa',
  userQuestion = '',
  sentence = '',
  currentAnswer = '',
  chatHistory = [],
  existingExamples = [],
  exampleContext = null,
  exampleCount = null,
  responseFormat = 'auto',
  contextStyle = 'auto',
  images = [],
  memory = '',
  followUpOf = '',
  followUpQuestionType = '',
}: {
  lessonId: number;
  questionId: string;
  mode?: string;
  userQuestion?: string;
  sentence?: string;
  currentAnswer?: string;
  chatHistory?: AiThreadMessage[];
  existingExamples?: string[];
  exampleContext?: { context?: string; en?: string; id?: string; reason?: string } | null;
  exampleCount?: number | null;
  responseFormat?: AiResponseFormat;
  contextStyle?: AiContextStyle;
  images?: AiImage[];
  memory?: string;
  followUpOf?: string;
  followUpQuestionType?: string;
}): Promise<Record<string, any>> {
  const found = findLessonAndQuestion({ lessonId, questionId });
  if (!found) {
    throw new Error(`Soal tidak ditemukan (lessonId=${lessonId}, questionId=${questionId}).`);
  }

  const allowedModes = ['qa', 'check_sentence', 'generate_examples', 'ask_example'];
  const normalizedMode = allowedModes.includes(mode) ? mode : 'qa';
  const inputText =
    normalizedMode === 'check_sentence'
      ? String(sentence || '').trim()
      : String(userQuestion || '').trim();

  if (normalizedMode !== 'generate_examples' && !inputText) {
    throw new Error(
      normalizedMode === 'check_sentence'
        ? 'Tulis 1 kalimat Bahasa Inggris terlebih dahulu.'
        : 'Tulis pertanyaan terlebih dahulu.'
    );
  }

  if (normalizedMode === 'ask_example' && !exampleContext?.en) {
    throw new Error('Kalimat contoh yang ditanyakan tidak ditemukan.');
  }

  const resolvedFormat =
    normalizedMode === 'qa'
      ? detectResponseFormat(followUpOf ? `${followUpOf} ${inputText}` : inputText, responseFormat)
      : 'explanation';
  const resolvedContextStyle = detectContextStyle(inputText, contextStyle);

  const prompt = buildScopedQuestionPrompt({
    lesson: found.lesson,
    question: found.question,
    mode: normalizedMode,
    userQuestion: inputText,
    sentence: inputText,
    currentAnswer,
    chatHistory,
    existingExamples,
    exampleContext,
    exampleCount,
    responseFormat,
    contextStyle,
    memory,
    followUpOf: normalizedMode === 'qa' ? followUpOf : '',
    followUpQuestionType,
  });

  const imageNote = images.length
    ? `\n\nSISWA MELAMPIRKAN ${images.length} GAMBAR (misal screenshot soal, catatan, atau kode). Baca isi gambar itu dan jadikan bagian utama dari pertanyaan siswa.`
    : '';
  const startedAt = Date.now();
  const result = await runWithModelFallback(
    (model) => getWorker(model),
    prompt + imageNote,
    images.length ? 90000 : 45000,
    tutorModelContext.getStore(),
    images,
    `tutor:${normalizedMode}${normalizedMode === 'qa' ? `:${resolvedFormat}` : ''}`
  );
  console.log(
    `[ai-tutor] ${normalizedMode} ${((Date.now() - startedAt) / 1000).toFixed(1)}s (model ${result.durationSeconds.toFixed(1)}s, ${result.model})`
  );
  const data = extractJsonObject(result.rawResponse) || { reply: result.rawResponse };

  if (normalizedMode === 'check_sentence') {
    let verdict = ['BENAR', 'HAMPIR_BENAR', 'SALAH'].includes(data.verdict)
      ? data.verdict
      : data.passed
      ? 'BENAR'
      : 'SALAH';
    // Beda cuma kapital / tanda baca (mis. "i am ready" vs "I am ready.") → tetap BENAR penuh
    if (verdict === 'HAMPIR_BENAR' && data.correction && sameIgnoringCaseAndPunctuation(inputText, data.correction)) {
      verdict = 'BENAR';
      data.correction = '';
    }
    return {
      mode: 'check_sentence',
      verdict,
      passed: Boolean(data.passed),
      reply: String(data.reply || result.rawResponse || ''),
      correction: String(data.correction || ''),
      why: String(data.why || ''),
      naturalTip: String(data.naturalTip || ''),
      realCases: normalizeCases(data.realCases, 4),
      durationSeconds: result.durationSeconds,
    };
  }

  if (normalizedMode === 'generate_examples') {
    return {
      mode: 'generate_examples',
      why: String(data.why || ''),
      examples: normalizeCases(data.examples, 12),
      durationSeconds: result.durationSeconds,
    };
  }

  if (normalizedMode === 'ask_example') {
    const inScope = data.inScope !== false;
    const miniExamples = inScope
      ? normalizeSimpleExamples(data.miniExamples, data.miniExampleEn, data.miniExampleId, 12)
      : [];
    return {
      mode: 'ask_example',
      inScope,
      reply: String(data.reply || result.rawResponse || ''),
      miniExamples,
      miniExampleEn: miniExamples[0]?.en || '',
      miniExampleId: miniExamples[0]?.id || '',
      durationSeconds: result.durationSeconds,
    };
  }

  const inScope = data.inScope !== false;
  // Siswa minta penjelasan saja: buang contoh walau model tetap mengirimnya
  const explanationOnly = isExplanationOnlyRequest(inputText) && resolvedFormat === 'explanation';
  let examples =
    inScope && !explanationOnly
      ? normalizeSimpleExamples(data.examples, data.exampleEn, data.exampleId, 12)
      : [];
  if (resolvedFormat === 'practice') {
    examples = examples.map(fixPracticeItem).filter((x): x is AiThreadExample => Boolean(x));
  }
  const meta: AiThreadMeta = {
    responseFormat: resolvedFormat,
    contextStyle: resolvedContextStyle,
    leftTitle: String(data.leftTitle || '').trim() || undefined,
    rightTitle: String(data.rightTitle || '').trim() || undefined,
  };
  return {
    mode: 'qa',
    responseFormat: resolvedFormat,
    meta,
    inScope,
    reply: String(data.reply || result.rawResponse || ''),
    examples,
    exampleEn: examples[0]?.en || '',
    exampleId: examples[0]?.id || '',
    durationSeconds: result.durationSeconds,
  };
}

/**
 * Cek jawaban latihan dari tutor. Benar/salahnya dari kunci (instan, tidak berubah-ubah),
 * AI hanya menjelaskan kenapa, termasuk saat jawaban siswa berbeda tapi tetap benar.
 */
export async function checkPracticeAnswer({
  lessonId,
  questionId,
  exercise,
  userAnswer,
}: {
  lessonId: number;
  questionId: string;
  exercise: {
    en: string;
    id?: string;
    answer?: string;
    acceptedAnswers?: string[];
    context?: string;
    kind?: 'mcq' | 'lego' | 'blank' | 'sentence' | 'challenge';
    requiredKeywords?: string[];
  };
  userAnswer: string;
}): Promise<{ correct: boolean; correctAnswer: string; explanation: string; tip: string }> {
  const found = findLessonAndQuestion({ lessonId, questionId });
  if (!found) throw new Error('Soal tidak ditemukan.');

  const norm = (t: unknown) =>
    String(t || '')
      .toLowerCase()
      .replace(/[.,!?;:"()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const key = String(exercise.answer || '').trim();
  const accepted = [key, ...(exercise.acceptedAnswers || [])].map(norm).filter(Boolean);
  const user = norm(userAnswer);
  // Siswa boleh mengisi bagian kosong saja atau menulis kalimat utuh
  const isSentence = exercise.kind === 'sentence';
  const isFree = exercise.kind === 'challenge';
  // Kalimat utuh & latihan bebas: banyak jawaban bisa benar, AI yang menilai.
  // Pilihan ganda / susun kata / isi titik: benar-salah dari kunci.
  const fullSentences =
    isSentence || isFree || exercise.kind === 'lego' ? [] : accepted.map((a) => norm(exercise.en.replace(/_{2,}/, a)));
  const keyMatch =
    !isFree &&
    accepted.length > 0 &&
    [...accepted, ...fullSentences].some((a) => a === user || sameIgnoringCaseAndPunctuation(a, user));

  const prompt = [
    `PERTEMUAN: ${found.lesson.title}`,
    `ATURAN INTI: ${found.lesson.goldenRule}`,
    '',
    'Kamu guru bahasa Inggris yang sabar untuk programmer pemula Indonesia.',
    'JANGAN memanggil tool apapun. Balas HANYA satu objek JSON valid.',
    '',
    isFree
      ? `Soal latihan bebas: ${exercise.id || exercise.en}. Kata kunci pola: ${(exercise.requiredKeywords || []).join(', ') || '-'}`
      : isSentence || exercise.kind === 'lego'
      ? `Soal latihan: tulis/susun dalam bahasa Inggris kalimat Indonesia ini: "${exercise.id || ''}"`
      : `Soal latihan: "${exercise.en}" (arti: ${exercise.id || '-'})`,
    key
      ? `${isSentence ? 'Contoh jawaban acuan' : 'Kunci jawaban'}: "${key}"${accepted.length > 1 ? ` (juga diterima: ${accepted.slice(1).join(', ')})` : ''}`
      : 'Tidak ada kunci, nilai sendiri.',
    isFree
      ? 'Ini latihan bebas: nilai apakah kalimat siswa benar secara grammar, memakai pola pertemuan, dan nyambung dengan tugas. Tidak harus mirip contoh jawaban. Huruf kapital dan tanda baca DIABAIKAN.'
      : isSentence
      ? 'Ini latihan menulis kalimat utuh: banyak jawaban bisa benar. Nilai dari grammar dan apakah maknanya sesuai kalimat Indonesia, BUKAN dari kemiripan dengan jawaban acuan. Huruf kapital dan tanda baca (titik, koma, tanda tanya, apostrof) DIABAIKAN sepenuhnya dan jangan disebut. Salah ketik kata yang kecil boleh benar, tapi sebutkan di explanation.'
      : '',
    `Jawaban siswa: "${userAnswer}"`,
    keyMatch ? 'Jawaban siswa SAMA dengan kunci (benar).' : 'Jawaban siswa TIDAK sama dengan kunci.',
    '',
    'Tugas:',
    '- correct: true jika jawaban siswa benar. Kalau tidak sama dengan kunci tapi tetap benar secara grammar dan makna, boleh true.',
    '- explanation: 2-3 kalimat Indonesia. Jika salah, jelaskan bagian mana yang keliru dan perbaikannya. Jika benar, kuatkan alasannya.',
    isSentence || isFree
      ? '- correctAnswer: kalimat jawaban siswa yang sudah diperbaiki (atau jawaban acuan bila jawaban siswa jauh berbeda). Jika jawaban siswa sudah benar, isi dengan jawaban siswa.'
      : '- correctAnswer: isian yang benar.',
    '- tip: 1 kalimat cara mengingat aturan ini.',
    'Format: {"correct":true,"correctAnswer":"...","explanation":"...","tip":"..."}',
  ].join('\n');

  const result = await runWithModelFallback(
    (model) => getWorker(model),
    prompt,
    45000,
    tutorModelContext.getStore(),
    undefined,
    'practice-check'
  );
  const data = extractJsonObject(result.rawResponse) || {};
  return {
    // Kunci yang cocok selalu benar; selain itu AI yang memutuskan
    // Tipe dengan kunci pasti: hanya kunci yang menentukan; kalimat utuh / bebas: keputusan AI
    correct:
      keyMatch ||
      ((isSentence || isFree || accepted.length === 0) && data.correct === true) ||
      (exercise.kind === 'blank' && data.correct === true),
    correctAnswer: String(data.correctAnswer || key || ''),
    explanation: String(data.explanation || result.rawResponse || ''),
    tip: String(data.tip || ''),
  };
}

// ---------------------------------------------------------------------------
// Penjelasan kata untuk Contekan Cepat: Buku Saku dulu, AI kalau belum ada (lalu disimpan)
// ---------------------------------------------------------------------------

export interface WordExplanation {
  term: string;
  meaning: string;
  /** verb = kata kerja; selain itu kata sifat/benda/penghubung/dst */
  wordType: 'verb' | 'non-verb';
  wordTypeLabel: string;
  usage: string;
  conditions: string[];
  examples: Array<{ en: string; id: string }>;
  trap?: string;
  source: 'handbook' | 'ai';
}

const normTerm = (t: string) => String(t || '').toLowerCase().replace(/[.,!?;:"()]/g, ' ').replace(/\s+/g, ' ').trim();

function fromHandbook(term: string): WordExplanation | null {
  let entries: HandbookEntry[];
  try {
    entries = getHandbookFromDb();
  } catch {
    return null;
  }
  const key = normTerm(term);
  const e = entries.find((x) => [x.keyword, ...(x.aliases || [])].some((k) => normTerm(k) === key));
  if (!e) return null;
  const isVerb = e.partOfSpeech === 'verb' || /kata kerja/i.test(e.category);
  return {
    term: e.keyword,
    meaning: e.meaningId,
    wordType: isVerb ? 'verb' : 'non-verb',
    wordTypeLabel: isVerb ? 'Kata kerja' : e.category,
    usage: e.simpleExplain,
    conditions: [`Pola: ${e.quickFormula}`],
    examples: (e.examples || []).slice(0, 3).map((x) => ({ en: x.en, id: x.id })),
    trap: e.trapNote || undefined,
    source: 'handbook',
  };
}

function wordCacheGet(term: string): WordExplanation | null {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS word_explanations (
    term TEXT PRIMARY KEY, explanation_json TEXT NOT NULL, created_at TEXT NOT NULL)`);
  const row = db.prepare('SELECT explanation_json FROM word_explanations WHERE term = ?').get(normTerm(term)) as
    | { explanation_json: string }
    | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.explanation_json);
  } catch {
    return null;
  }
}

export async function explainWord(term: string, lessonTitle = ''): Promise<WordExplanation> {
  const clean = String(term || '').trim().slice(0, 80);
  if (!clean) throw new Error('Tulis kata atau frasa yang ingin dicari.');
  // Penjelasan selalu dari AI; Buku Saku hanya jadi referensi supaya konsisten dengan materi aplikasi
  const hb = fromHandbook(clean);
  const cached = wordCacheGet(clean);
  if (cached) return cached;

  const prompt = [
    'Kamu guru bahasa Inggris untuk programmer pemula Indonesia. JANGAN memanggil tool. Balas HANYA satu objek JSON valid.',
    lessonTitle ? `Siswa sedang belajar: ${lessonTitle}` : '',
    `Jelaskan kata/frasa bahasa Inggris: "${clean}"`,
    hb ? `Referensi Buku Saku aplikasi (jangan bertentangan): ${hb.term} = ${hb.meaning}. ${hb.usage} ${hb.conditions.join(' ')}` : '',
    'Kalau yang ditulis bukan bahasa Inggris (mis. kata Indonesia), jelaskan padanan bahasa Inggris yang paling umum.',
    'Kalau bukan tentang bahasa Inggris sama sekali, isi meaning dengan "Bukan kata bahasa Inggris" dan field lain kosong.',
    'Format:',
    '{"term":"kata Inggris","meaning":"arti Indonesia singkat","wordType":"verb atau non-verb","wordTypeLabel":"Kata kerja / Kata sifat / Kata benda / Kata penghubung / Kata depan / Kata ganti / Frasa",' +
      '"usage":"1-2 kalimat: KAPAN dan KENAPA kata ini dipakai","conditions":["2-4 kondisi/situasi pemakaian, tiap poin singkat"],' +
      '"examples":[{"en":"kalimat contoh","id":"arti"}],"trap":"1 kesalahan umum pemula, boleh kosong"}',
    'examples berisi 2-3 kalimat pendek dari situasi kerja programmer atau sehari-hari.',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'word-explain');
  const d = extractJsonObject(result.rawResponse) || {};
  const explanation: WordExplanation = {
    term: String(d.term || clean).trim(),
    meaning: String(d.meaning || '').trim(),
    wordType: d.wordType === 'verb' ? 'verb' : 'non-verb',
    wordTypeLabel: String(d.wordTypeLabel || (d.wordType === 'verb' ? 'Kata kerja' : 'Bukan kata kerja')).trim(),
    usage: String(d.usage || '').trim(),
    conditions: Array.isArray(d.conditions) ? d.conditions.map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 5) : [],
    examples: Array.isArray(d.examples)
      ? d.examples
          .filter((x: any) => x && x.en)
          .slice(0, 3)
          .map((x: any) => ({ en: String(x.en).trim(), id: String(x.id || '').trim() }))
      : [],
    trap: String(d.trap || '').trim() || undefined,
    source: 'ai',
  };
  if (!explanation.meaning) throw new Error('AI tidak bisa menjelaskan kata ini, coba tulis ulang.');
  if (explanation.usage) {
    getDb()
      .prepare('INSERT OR REPLACE INTO word_explanations (term, explanation_json, created_at) VALUES (?, ?, ?)')
      .run(normTerm(clean), JSON.stringify(explanation), new Date().toISOString());
  }
  return explanation;
}

// ---------------------------------------------------------------------------
// Penjelasan detail per rumus di tab Materi (AI, disimpan sekali untuk semua siswa)
// ---------------------------------------------------------------------------

export interface FormulaExplanation {
  summary: string;
  steps: string[];
  blocks: Array<{ part: string; meaning: string }>;
  whenToUse: string[];
  whenNotToUse: string[];
  mistakes: Array<{ wrong: string; right: string; why: string }>;
  examples: Array<{ context: string; en: string; id: string }>;
  tip: string;
}

interface FormulaInput {
  label: string;
  blocks: Array<{ text: string; type?: string }>;
  examples: Array<{ en: string; id: string }>;
}

function formulaKey(lessonId: number, f: FormulaInput): string {
  return `${lessonId}::${f.label}::${f.blocks.map((b) => b.text).join('+')}`.toLowerCase();
}

export async function explainFormula(
  lesson: { id: number; title: string; goldenRule: string },
  formula: FormulaInput
): Promise<FormulaExplanation> {
  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS formula_explanations (
    key TEXT PRIMARY KEY, explanation_json TEXT NOT NULL, created_at TEXT NOT NULL)`);
  const key = formulaKey(lesson.id, formula);
  const row = db.prepare('SELECT explanation_json FROM formula_explanations WHERE key = ?').get(key) as
    | { explanation_json: string }
    | undefined;
  if (row) {
    try {
      return JSON.parse(row.explanation_json);
    } catch {
      // rusak → buat ulang
    }
  }

  const prompt = [
    'Kamu guru bahasa Inggris yang sabar untuk programmer pemula Indonesia. JANGAN memanggil tool. Balas HANYA satu objek JSON valid.',
    `Pertemuan: ${lesson.title}`,
    `Aturan inti pertemuan: ${lesson.goldenRule}`,
    `Rumus: ${formula.label}`,
    `Susunan: ${formula.blocks.map((b) => b.text).join(' + ')}`,
    `Contoh dari materi: ${formula.examples.map((e) => `${e.en} (${e.id})`).join(' | ')}`,
    '',
    'Buat penjelasan DETAIL tapi mudah dipahami pemula, dalam bahasa Indonesia:',
    '{"summary":"2-3 kalimat inti rumus ini dan kenapa penting",',
    '"steps":["3-5 langkah cara menyusun kalimat dengan rumus ini, urut"],',
    '"blocks":[{"part":"teks balok persis seperti di susunan","meaning":"fungsi balok ini + contoh isinya"}],',
    '"whenToUse":["3-4 situasi nyata (kerja programmer & sehari-hari) kapan rumus ini dipakai"],',
    '"whenNotToUse":["2-3 situasi yang mirip tapi BUKAN pakai rumus ini, sebut rumus yang benar"],',
    '"mistakes":[{"wrong":"kalimat salah yang sering ditulis pemula","right":"kalimat benar","why":"1 kalimat alasan"}],',
    '"examples":[{"context":"situasi singkat","en":"kalimat baru","id":"arti"}],',
    '"tip":"1 kalimat cara cepat mengingat"}',
    'mistakes 3 item, examples 4 item yang BERBEDA dari contoh materi.',
  ].join('\n');

  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'formula-explain');
  const d = extractJsonObject(result.rawResponse) || {};
  const strs = (v: unknown, n: number) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, n) : [];
  const explanation: FormulaExplanation = {
    summary: String(d.summary || '').trim(),
    steps: strs(d.steps, 6),
    blocks: Array.isArray(d.blocks)
      ? d.blocks
          .filter((b: any) => b && b.part && b.meaning)
          .slice(0, 8)
          .map((b: any) => ({ part: String(b.part).trim(), meaning: String(b.meaning).trim() }))
      : [],
    whenToUse: strs(d.whenToUse, 5),
    whenNotToUse: strs(d.whenNotToUse, 4),
    mistakes: Array.isArray(d.mistakes)
      ? d.mistakes
          .filter((m: any) => m && m.wrong && m.right)
          .slice(0, 4)
          .map((m: any) => ({ wrong: String(m.wrong).trim(), right: String(m.right).trim(), why: String(m.why || '').trim() }))
      : [],
    examples: Array.isArray(d.examples)
      ? d.examples
          .filter((x: any) => x && x.en)
          .slice(0, 5)
          .map((x: any) => ({ context: String(x.context || '').trim(), en: String(x.en).trim(), id: String(x.id || '').trim() }))
      : [],
    tip: String(d.tip || '').trim(),
  };
  if (!explanation.summary || explanation.steps.length === 0) {
    throw new Error('AI belum berhasil membuat penjelasan, coba lagi.');
  }
  db.prepare('INSERT OR REPLACE INTO formula_explanations (key, explanation_json, created_at) VALUES (?, ?, ?)').run(
    key,
    JSON.stringify(explanation),
    new Date().toISOString()
  );
  return explanation;
}

// ---------------------------------------------------------------------------
// Jawaban salah: bandingkan jawaban siswa vs jawaban benar, masing-masing "dipakai kapan"
// ---------------------------------------------------------------------------

export interface WrongAnswerExplanation {
  whyWrong: string;
  yourAnswer: { text: string; usage: string; examples: Array<{ en: string; id: string }> };
  correctAnswer: { text: string; usage: string; examples: Array<{ en: string; id: string }> };
  fixedSentence: string;
  tip: string;
}

export async function explainWrongAnswer(lessonId: number, questionId: string, userAnswer: string): Promise<WrongAnswerExplanation> {
  const found = findLessonAndQuestion({ lessonId, questionId });
  if (!found) throw new Error('Soal tidak ditemukan.');
  const { lesson, question } = found;
  const correct = question.acceptedAnswers?.[0];
  const answer = String(userAnswer || '').trim().slice(0, 300);
  if (!correct || !answer) throw new Error('Tidak ada pembanding untuk soal ini.');

  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS wrong_explanations (
    key TEXT PRIMARY KEY, explanation_json TEXT NOT NULL, created_at TEXT NOT NULL)`);
  const key = `${questionId}::${normTerm(answer)}`;
  const row = db.prepare('SELECT explanation_json FROM wrong_explanations WHERE key = ?').get(key) as
    | { explanation_json: string }
    | undefined;
  if (row) {
    try {
      return JSON.parse(row.explanation_json);
    } catch {
      // buat ulang
    }
  }

  const prompt = [
    'Kamu guru bahasa Inggris yang sabar untuk programmer pemula Indonesia. JANGAN memanggil tool. Balas HANYA satu objek JSON valid.',
    `Pertemuan: ${lesson.title}. Aturan inti: ${lesson.goldenRule}`,
    `Soal: ${question.prompt}`,
    question.template ? `Template: ${question.template}` : '',
    question.options ? `Pilihan: ${question.options.join(', ')}` : '',
    `Jawaban benar: "${correct}"`,
    `Jawaban siswa (SALAH): "${answer}"`,
    '',
    'Tugas: bantu siswa cepat paham dengan MEMBANDINGKAN jawabannya dengan jawaban benar.',
    '- whyWrong: 1-2 kalimat kenapa jawaban siswa tidak cocok DI SOAL INI.',
    '- yourAnswer: bagian/kata yang dipakai siswa (mis. "to"). usage = KAPAN kata/pola itu sebenarnya BENAR dipakai (1-2 kalimat), examples = 2 kalimat contoh yang BENAR memakai kata/pola itu.',
    '- correctAnswer: bagian/kata yang benar (mis. "for"). usage = kapan dipakai dan kenapa cocok di soal ini, examples = 2 kalimat contoh lain.',
    '- Kalau jawaban siswa bukan kata yang sah sama sekali (salah ketik/acak), isi yourAnswer.usage dengan penjelasan singkat kenapa bukan pilihan yang benar dan examples [].',
    '- fixedSentence: kalimat utuh yang benar. tip: 1 kalimat cara membedakan keduanya.',
    'Format: {"whyWrong":"...","yourAnswer":{"text":"to","usage":"...","examples":[{"en":"...","id":"..."}]},"correctAnswer":{"text":"for","usage":"...","examples":[{"en":"...","id":"..."}]},"fixedSentence":"...","tip":"..."}',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'wrong-explain');
  const d = extractJsonObject(result.rawResponse) || {};
  const side = (v: any, fallback: string) => ({
    text: String(v?.text || fallback).trim(),
    usage: String(v?.usage || '').trim(),
    examples: Array.isArray(v?.examples)
      ? v.examples
          .filter((x: any) => x && x.en)
          .slice(0, 3)
          .map((x: any) => ({ en: String(x.en).trim(), id: String(x.id || '').trim() }))
      : [],
  });
  const explanation: WrongAnswerExplanation = {
    whyWrong: String(d.whyWrong || '').trim(),
    yourAnswer: side(d.yourAnswer, answer),
    correctAnswer: side(d.correctAnswer, correct),
    fixedSentence: String(d.fixedSentence || '').trim(),
    tip: String(d.tip || '').trim(),
  };
  if (!explanation.whyWrong) throw new Error('AI belum berhasil menjelaskan, coba lagi.');
  db.prepare('INSERT OR REPLACE INTO wrong_explanations (key, explanation_json, created_at) VALUES (?, ?, ?)').run(
    key,
    JSON.stringify(explanation),
    new Date().toISOString()
  );
  return explanation;
}

// ---------------------------------------------------------------------------
// Pilihan ganda: alasan tiap pilihan (benar/salah) di soal ini
// ---------------------------------------------------------------------------

export interface OptionExplanation {
  text: string;
  correct: boolean;
  why: string;
  example: string;
}

export async function explainOptions(lessonId: number, questionId: string): Promise<OptionExplanation[]> {
  const found = findLessonAndQuestion({ lessonId, questionId });
  if (!found) throw new Error('Soal tidak ditemukan.');
  const { lesson, question } = found;
  const options = question.options || [];
  const correct = question.acceptedAnswers?.[0];
  if (options.length < 2 || !correct) throw new Error('Soal ini bukan pilihan ganda.');
  const isCorrect = (o: string) => normTerm(o) === normTerm(correct);

  const db = getDb();
  db.exec(`CREATE TABLE IF NOT EXISTS option_explanations (
    key TEXT PRIMARY KEY, explanation_json TEXT NOT NULL, created_at TEXT NOT NULL)`);
  const key = `${questionId}::${options.map(normTerm).join('|')}`;
  const row = db.prepare('SELECT explanation_json FROM option_explanations WHERE key = ?').get(key) as
    | { explanation_json: string }
    | undefined;
  if (row) {
    try {
      return JSON.parse(row.explanation_json);
    } catch {
      // buat ulang
    }
  }

  const prompt = [
    'Kamu guru bahasa Inggris yang sabar untuk programmer pemula Indonesia. JANGAN memanggil tool. Balas HANYA satu objek JSON valid.',
    `Pertemuan: ${lesson.title}. Aturan inti: ${lesson.goldenRule}`,
    `Soal: ${question.prompt}`,
    question.template ? `Template: ${question.template}` : '',
    `Pilihan: ${options.map((o) => `"${o}"`).join(', ')}`,
    `Jawaban benar: "${correct}"`,
    '',
    'Untuk SETIAP pilihan, jelaskan dalam 1-2 kalimat Indonesia sederhana:',
    '- pilihan benar: kenapa cocok di kalimat ini.',
    '- pilihan salah: kenapa TIDAK cocok di kalimat ini, dan kapan kata itu sebenarnya dipakai.',
    '- example: untuk pilihan salah, 1 kalimat Inggris pendek yang BENAR memakai kata itu. Untuk pilihan benar, kosongkan.',
    'Format: {"options":[{"text":"in","why":"...","example":"..."}]}',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'options-explain');
  const d = extractJsonObject(result.rawResponse) || {};
  const byText = new Map<string, any>(
    (Array.isArray(d.options) ? d.options : []).filter((x: any) => x?.text).map((x: any) => [normTerm(String(x.text)), x])
  );
  const explanation: OptionExplanation[] = options.map((o) => {
    const item = byText.get(normTerm(o));
    return {
      text: o,
      correct: isCorrect(o),
      why: String(item?.why || '').trim(),
      example: isCorrect(o) ? '' : String(item?.example || '').trim(),
    };
  });
  if (explanation.some((x) => !x.why)) throw new Error('AI belum berhasil menjelaskan, coba lagi.');
  db.prepare('INSERT OR REPLACE INTO option_explanations (key, explanation_json, created_at) VALUES (?, ?, ?)').run(
    key,
    JSON.stringify(explanation),
    new Date().toISOString()
  );
  return explanation;
}

// ---------------------------------------------------------------------------
// Tanya AI global: chat bebas seputar bahasa Inggris, tidak terikat soal tertentu
// ---------------------------------------------------------------------------

export interface GlobalChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export async function askGlobalChat({
  question,
  history = [],
  lessonTitle = '',
  theme = DEFAULT_THEME,
}: {
  question: string;
  history?: GlobalChatTurn[];
  lessonTitle?: string;
  theme?: ThemeId;
}): Promise<{ reply: string; examples: Array<{ en: string; id: string; note?: string }>; inScope: boolean }> {
  const q = String(question || '').trim().slice(0, 2000);
  if (!q) throw new Error('Pertanyaan kosong');
  const recent = history
    .slice(-8)
    .map((t) => `${t.role === 'user' ? 'Siswa' : 'Tutor'}: ${String(t.text || '').slice(0, 1200)}`)
    .join('\n');

  const prompt = [
    `Kamu tutor bahasa Inggris untuk ${THEMES[theme].audience} (pemula sampai menengah).`,
    'Jawab dalam bahasa Indonesia santai dan jelas. Kalimat bahasa Inggris tetap dalam bahasa Inggris.',
    `Fokus: grammar, kosakata, pengucapan, terjemahan. Ambil contoh kalimat dari tema: ${THEMES[theme].world}.`,
    'Kalau pertanyaan di luar belajar bahasa Inggris, tolak dengan sopan (inScope false) dan arahkan kembali.',
    'Kalau siswa bertanya "kenapa pakai X", jelaskan ATURANnya, bandingkan dengan pilihan yang salah, lalu beri pola rumus.',
    'Pertanyaan pendek seperti "lagi", "contoh lain", "maksudnya?" merujuk ke percakapan sebelumnya.',
    'Format reply: markdown ringkas. Pakai **tebal** untuk kata kunci, daftar bernomor untuk langkah, `kode` untuk rumus.',
    'Jangan bertele-tele: maksimal ~200 kata kecuali siswa minta detail. Jangan pakai emoji.',
    lessonTitle ? `Siswa sedang belajar: ${lessonTitle}.` : '',
    recent ? `\nPercakapan sebelumnya:\n${recent}` : '',
    `\nPertanyaan siswa sekarang: ${q}`,
    '\nBalas HANYA JSON: {"inScope": true, "reply": "markdown", "examples": [{"en": "kalimat Inggris", "id": "terjemahan", "note": "kenapa benar, singkat"}]}',
    'examples berisi 2-4 contoh kalimat yang relevan (boleh kosong kalau tidak perlu).',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'global-chat');
  const d = extractJsonObject(result.rawResponse);
  if (!d) {
    const raw = String(result.rawResponse || '').trim();
    if (!raw) throw new Error('AI tidak memberi jawaban, coba lagi');
    return { reply: raw, examples: [], inScope: true };
  }
  const examples = Array.isArray(d.examples)
    ? d.examples
        .filter((e: any) => e && e.en)
        .slice(0, 5)
        .map((e: any) => ({ en: String(e.en), id: String(e.id || ''), note: e.note ? String(e.note) : undefined }))
    : [];
  return { reply: String(d.reply || ''), examples, inScope: d.inScope !== false };
}

export type FreeWriteVerdict = 'benar' | 'kurang_natural' | 'salah';
export interface FreeWriteResult {
  verdict: FreeWriteVerdict;
  summary: string;
  corrected: string;
  natural: string;
  points: string[];
  alternatives: Array<{ en: string; id: string }>;
}

/** Latihan Bebas: nilai satu kalimat buatan siswa tanpa skor. Kalimat yang sudah benar tetap dinyatakan benar. */
export async function checkFreeSentence({
  task,
  rule,
  sentence,
  theme = DEFAULT_THEME,
}: {
  task: string;
  rule: string;
  sentence: string;
  theme?: ThemeId;
}): Promise<FreeWriteResult> {
  const s = String(sentence || '').trim().slice(0, 600);
  if (!s) throw new Error('Kalimat masih kosong');
  const prompt = [
    `Kamu tutor bahasa Inggris yang ramah untuk ${THEMES[theme].audience}.`,
    `Variasi dan contoh pakai tema: ${THEMES[theme].world}.`,
    'Siswa menulis kalimat bebas. Nilai kalimatnya, TANPA skor.',
    `Tugas: ${String(task || 'bebas').slice(0, 300)}`,
    rule ? `Aturan tugas: ${String(rule).slice(0, 300)}` : '',
    `Kalimat siswa: "${s}"`,
    'verdict:',
    '- "benar": grammar benar DAN memenuhi tugas. Kalimat yang benar JANGAN dianggap salah hanya karena ada cara lain.',
    '- "kurang_natural": grammar benar/hampir benar tapi terdengar kaku, atau belum memenuhi aturan tugas.',
    '- "salah": ada kesalahan grammar/kata yang jelas keliru (mis. "I name Yoga", kata kerja hilang, tense salah).',
    '- Typo ejaan saja BUKAN "salah": pakai "kurang_natural".',
    '- Huruf kapital & tanda baca (titik, koma) TIDAK dinilai sama sekali: kalau hanya itu yang beda, verdict "benar". Jangan sebut di summary atau points (boleh dibetulkan diam-diam di corrected).',
    'summary harus konsisten dengan verdict.',
    'Jelaskan dalam bahasa Indonesia santai, singkat, semangati siswa. Jangan pakai emoji.',
    'Balas HANYA JSON: {"verdict":"benar|kurang_natural|salah","summary":"1-2 kalimat penilaian","corrected":"perbaikan MINIMAL: kata & urutan siswa dipertahankan, hanya kata yang salah diganti (sama persis dengan kalimat siswa kalau sudah benar)","natural":"versi yang paling natural dipakai native speaker","points":["tiap kesalahan: \"kata salah\" -> \"kata benar\" + alasan singkat, atau kenapa sudah benar; maks 3"],"alternatives":[{"en":"variasi lain","id":"artinya"}]}',
    'alternatives 2-3 variasi yang tetap memenuhi tugas.',
  ]
    .filter(Boolean)
    .join('\n');
  const result = await runWithModelFallback((m) => getWorker(m), prompt, 90000, tutorModelContext.getStore(), undefined, 'free-write');
  const d = extractJsonObject(result.rawResponse);
  if (!d) throw new Error('AI tidak memberi penilaian, coba lagi');
  const verdict: FreeWriteVerdict = ['benar', 'kurang_natural', 'salah'].includes(d.verdict) ? d.verdict : 'kurang_natural';
  return {
    verdict,
    summary: String(d.summary || ''),
    corrected: String(d.corrected || s),
    natural: String(d.natural || ''),
    points: Array.isArray(d.points) ? d.points.map(String).slice(0, 4) : [],
    alternatives: Array.isArray(d.alternatives)
      ? d.alternatives.filter((a: any) => a && a.en).slice(0, 3).map((a: any) => ({ en: String(a.en), id: String(a.id || '') }))
      : [],
  };
}
