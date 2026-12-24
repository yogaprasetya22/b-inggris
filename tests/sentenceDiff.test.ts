import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffSentence, tokenize, type IssueKind } from '../src/utils/sentenceDiff.ts';

const raw: string[] = JSON.parse(readFileSync(new URL('./fixtures/sentences.json', import.meta.url), 'utf8'));
const corpus = raw.map((s) => {
  const t = s.trim().replace(/[.!?]$/, '');
  return t[0].toUpperCase() + t.slice(1) + '.';
});

// PRNG tetap supaya hasil uji bisa diulang
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

// Mutasi bekerja di token kata; tanda baca (koma) dikembalikan ke tempatnya saat digabung
const words = (s: string) => tokenize(s).filter((t) => t !== '.');
const join = (ws: string[]) => ws.join(' ').replace(/ ,/g, ',') + '.';
const FILLERS = ['really', 'very', 'also', 'just', 'please', 'quickly'];
const SWAPS = ['banana', 'window', 'yellow', 'jump', 'river', 'pencil'];

type Mutation = { name: IssueKind; apply: (ws: string[]) => { ws: string[]; word: string } | null };

const typoOf = (w: string) => {
  if (w.length < 4) return null;
  const k = 1 + Math.floor(rand() * (w.length - 2));
  const ops = [
    () => w.slice(0, k) + w[k] + w.slice(k), // huruf dobel
    () => w.slice(0, k) + w.slice(k + 1), // huruf hilang
    () => w.slice(0, k - 1) + w[k] + w[k - 1] + w.slice(k + 1), // tertukar
    () => (w.endsWith('ing') ? w.slice(0, -3) + 'eing' : w.slice(0, k) + 'x' + w.slice(k + 1)), // makeing
  ];
  const out = pick(ops)();
  return out.toLowerCase() === w.toLowerCase() ? null : out;
};

const MUTATIONS: Mutation[] = [
  {
    name: 'typo',
    apply: (ws) => {
      const idx = ws.map((w, i) => (w.length >= 4 ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return null;
      const i = pick(idx);
      const t = typoOf(ws[i]);
      if (!t || ws.some((w) => w.toLowerCase() === t.toLowerCase())) return null;
      return { ws: ws.map((w, j) => (j === i ? t : w)), word: ws[i] };
    },
  },
  {
    name: 'kurang',
    apply: (ws) => {
      if (ws.length < 4) return null;
      const i = 1 + Math.floor(rand() * (ws.length - 1));
      return { ws: ws.filter((_, j) => j !== i), word: ws[i] };
    },
  },
  {
    name: 'lebih',
    apply: (ws) => {
      const f = pick(FILLERS);
      if (ws.some((w) => w.toLowerCase() === f)) return null;
      const i = 1 + Math.floor(rand() * (ws.length - 1));
      return { ws: [...ws.slice(0, i), f, ...ws.slice(i)], word: f };
    },
  },
  {
    name: 'kata_salah',
    apply: (ws) => {
      const i = 1 + Math.floor(rand() * (ws.length - 1));
      const r = pick(SWAPS);
      if (ws.some((w) => w.toLowerCase() === r)) return null;
      return { ws: ws.map((w, j) => (j === i ? r : w)), word: ws[i] };
    },
  },
  {
    name: 'urutan',
    apply: (ws) => {
      if (ws.length < 4) return null;
      const i = 1 + Math.floor(rand() * (ws.length - 2));
      if (ws[i].toLowerCase() === ws[i + 1].toLowerCase()) return null;
      const out = [...ws];
      [out[i], out[i + 1]] = [out[i + 1], out[i]];
      return { ws: out, word: '' };
    },
  },
  {
    name: 'kapital',
    apply: (ws) => (ws[0][0] === ws[0][0].toLowerCase() ? null : { ws: [ws[0].toLowerCase(), ...ws.slice(1)], word: ws[0] }),
  },
];

test('kalimat sama persis: tidak ada kesalahan', () => {
  for (const s of corpus) assert.deepEqual(diffSentence(s, s).issues, []);
});

test('contoh dari HP: "makeing" terdeteksi salah ketik', () => {
  const d = diffSentence('we are makeing this app to review the bug', 'We are making this app to review the bug.');
  const kinds = d.issues.map((i) => i.kind).sort();
  assert.deepEqual(kinds, ['kapital', 'tanda_baca', 'typo']);
  assert.equal(d.issues.find((i) => i.kind === 'typo')?.to, 'making');
});

test('bentuk kata & apostrof diberi label sendiri', () => {
  const a = diffSentence('The page is loading very slow', 'The page is loading very slowly');
  assert.deepEqual(a.issues.map((i) => i.kind), ['bentuk']);
  const b = diffSentence('I dont know why', "I don't know why");
  assert.deepEqual(b.issues.map((i) => i.kind), ['tanda_baca']);
  assert.ok(b.minorOnly);
  assert.deepEqual(diffSentence('I am fix the bug', 'I am fixing the bug').issues.map((i) => i.kind), ['bentuk']);
});

test('ribuan sampel acak: jenis kesalahan yang dibuat selalu terdeteksi tepat', () => {
  const N = 6000;
  const tally: Record<string, { ok: number; total: number; fails: string[] }> = {};
  let made = 0;
  while (made < N) {
    const target = pick(corpus);
    const m = pick(MUTATIONS);
    const r = m.apply(words(target));
    if (!r) continue;
    made++;
    const user = join(r.ws);
    const d = diffSentence(user, target);
    const t = (tally[m.name] ||= { ok: 0, total: 0, fails: [] });
    t.total++;
    const kinds = d.issues.map((i) => i.kind);
    const hit =
      kinds.length === 1 &&
      kinds[0] === m.name &&
      (m.name === 'urutan' || m.name === 'lebih'
        ? true
        : (d.issues[0].to || d.issues[0].from || '').toLowerCase() === r.word.toLowerCase() ||
          d.issues[0].to?.toLowerCase() === r.word.toLowerCase());
    if (hit) t.ok++;
    else if (t.fails.length < 5) t.fails.push(`${m.name}: "${user}" vs "${target}" -> ${JSON.stringify(d.issues.map((i) => i.text))}`);
  }
  const report = Object.entries(tally).map(([k, v]) => `${k}: ${v.ok}/${v.total} (${((v.ok / v.total) * 100).toFixed(1)}%)`);
  console.log('\n' + report.join('\n'));
  for (const [k, v] of Object.entries(tally)) {
    if (v.fails.length) console.log(`contoh gagal ${k}:\n  ${v.fails.join('\n  ')}`);
    assert.ok(v.ok / v.total >= 0.99, `${k} hanya ${v.ok}/${v.total}`);
  }
});
