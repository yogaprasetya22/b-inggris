/**
 * Bandingkan kalimat murid dengan kalimat perbaikan, kata per kata, tanpa AI.
 * Hasilnya: potongan bertanda (untuk disorot) + daftar kesalahan berbahasa Indonesia.
 */

export type IssueKind = 'typo' | 'bentuk' | 'kapital' | 'tanda_baca' | 'kata_salah' | 'kurang' | 'lebih' | 'urutan';

export type DiffPart =
  | { kind: 'same'; text: string }
  | { kind: 'replace'; from: string; to: string; issue: IssueKind }
  | { kind: 'missing'; to: string; issue: IssueKind }
  | { kind: 'extra'; from: string; issue: IssueKind };

export interface Issue {
  kind: IssueKind;
  from?: string;
  to?: string;
  text: string;
}

export interface SentenceDiff {
  parts: DiffPart[];
  issues: Issue[];
  /** true jika hanya beda huruf besar/kecil atau tanda baca */
  minorOnly: boolean;
}

export const ISSUE_LABEL: Record<IssueKind, string> = {
  typo: 'Salah ketik',
  bentuk: 'Bentuk kata',
  kapital: 'Huruf besar',
  tanda_baca: 'Tanda baca',
  kata_salah: 'Kata kurang tepat',
  kurang: 'Kata kurang',
  lebih: 'Kata berlebih',
  urutan: 'Urutan kata',
};

const PUNCT = /^[.,!?;:"'()]+$/;

export function tokenize(s: string): string[] {
  return (
    s
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*|[.,!?;:"()]/g) || []
  );
}

const isPunct = (t: string) => PUNCT.test(t);

/** Jarak edit dengan huruf tertukar dihitung 1 (odnt -> dont). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

const SUFFIXES = ['s', 'es', 'ed', 'd', 'ing', 'ly', 'er', 'est', 'ies', 'ied'];

/** Kata dasar vs bentuk turunannya: fix/fixing, slow/slowly, make/making, run/running, try/tries. */
export function isWordForm(from: string, to: string): boolean {
  const [a, b] = [from.toLowerCase(), to.toLowerCase()].sort((x, y) => x.length - y.length);
  if (a === b || a.length < 2) return false;
  return SUFFIXES.some((suf) => {
    if (b === a + suf) return true;
    if (a.endsWith('e') && b === a.slice(0, -1) + suf) return true; // make -> making
    if (b === a + a[a.length - 1] + suf) return true; // run -> running
    if (a.endsWith('y') && b === a.slice(0, -1) + suf) return true; // try -> tries
    return false;
  });
}

const stripApos = (w: string) => w.toLowerCase().replace(/'/g, '');

/** Kata yang mirip ejaannya (makeing ~ making, teh ~ the) dianggap salah ketik. */
export function isTypo(from: string, to: string): boolean {
  const a = from.toLowerCase();
  const b = to.toLowerCase();
  if (a === b) return false;
  const d = editDistance(a, b);
  const len = Math.max(a.length, b.length);
  if (len <= 3) return d === 1 && a.length === b.length && sameLetters(a, b);
  return d <= (len <= 6 ? 2 : 3) && d / len <= 0.4;
}

const sameLetters = (a: string, b: string) => [...a].sort().join('') === [...b].sort().join('');

function lcs(a: string[], b: string[]): Array<[number, number]> {
  const A = a.map((t) => t.toLowerCase());
  const B = b.map((t) => t.toLowerCase());
  const dp = Array.from({ length: A.length + 1 }, () => new Array<number>(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--)
    for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) pairs.push([i++, j++]);
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Pasangkan kata yang dihapus & ditambah dalam satu celah: mirip = typo/kata salah, sisanya kurang/lebih. */
function alignGap(from: string[], to: string[]): DiffPart[] {
  const out: DiffPart[] = [];
  const f = from.filter((t) => !isPunct(t));
  const t = to.filter((x) => !isPunct(x));
  // tanda baca diperlakukan terpisah supaya tidak "memakan" pasangan kata
  for (const p of from.filter(isPunct)) out.push({ kind: 'extra', from: p, issue: 'tanda_baca' });
  let i = 0;
  let j = 0;
  while (i < f.length || j < t.length) {
    if (i < f.length && j < t.length) {
      if (stripApos(f[i]) === stripApos(t[j])) {
        out.push({ kind: 'replace', from: f[i++], to: t[j++], issue: 'tanda_baca' });
        continue;
      }
      if (isWordForm(f[i], t[j])) {
        out.push({ kind: 'replace', from: f[i++], to: t[j++], issue: 'bentuk' });
        continue;
      }
      const typo = isTypo(f[i], t[j]);
      // kata berikutnya lebih cocok? berarti kata ini memang kurang/lebih
      if (!typo && j + 1 < t.length && isTypo(f[i], t[j + 1])) {
        out.push({ kind: 'missing', to: t[j++], issue: 'kurang' });
        continue;
      }
      if (!typo && i + 1 < f.length && isTypo(f[i + 1], t[j])) {
        out.push({ kind: 'extra', from: f[i++], issue: 'lebih' });
        continue;
      }
      if (typo || f.length - i === t.length - j) {
        out.push({ kind: 'replace', from: f[i++], to: t[j++], issue: typo ? 'typo' : 'kata_salah' });
        continue;
      }
      if (f.length - i > t.length - j) out.push({ kind: 'extra', from: f[i++], issue: 'lebih' });
      else out.push({ kind: 'missing', to: t[j++], issue: 'kurang' });
    } else if (i < f.length) out.push({ kind: 'extra', from: f[i++], issue: 'lebih' });
    else out.push({ kind: 'missing', to: t[j++], issue: 'kurang' });
  }
  for (const p of to.filter(isPunct)) out.push({ kind: 'missing', to: p, issue: 'tanda_baca' });
  return out;
}

/** Kata yang sama muncul sebagai "kurang" di satu tempat dan "lebih" di tempat lain = urutan salah. */
function markOrder(parts: DiffPart[]): DiffPart[] {
  const extras = new Map<string, number>();
  parts.forEach((p, i) => p.kind === 'extra' && p.issue === 'lebih' && extras.set(p.from.toLowerCase(), i));
  const moved = new Set<number>();
  parts.forEach((p, i) => {
    if (p.kind !== 'missing' || p.issue !== 'kurang') return;
    const k = extras.get(p.to.toLowerCase());
    if (k !== undefined) {
      moved.add(i);
      moved.add(k);
      extras.delete(p.to.toLowerCase());
    }
  });
  return parts.map((p, i) =>
    moved.has(i) ? { ...p, issue: 'urutan' } : p,
  );
}

export function diffSentence(user: string, target: string): SentenceDiff {
  const a = tokenize(user);
  const b = tokenize(target);
  const pairs = lcs(a, b);
  let parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (i < pi || j < pj) parts.push(...alignGap(a.slice(i, pi), b.slice(j, pj)));
    if (pi < a.length) {
      parts.push(
        a[pi] === b[pj] ? { kind: 'same', text: a[pi] } : { kind: 'replace', from: a[pi], to: b[pj], issue: 'kapital' },
      );
    }
    i = pi + 1;
    j = pj + 1;
  }
  parts = markOrder(parts);
  const issues = parts.flatMap((p): Issue[] => (p.kind === 'same' ? [] : [describe(p)]));
  // "urutan" cukup disebut sekali per kata
  const seen = new Set<string>();
  const unique = issues.filter((x) => {
    const k = x.kind === 'urutan' ? `u:${(x.from || x.to || '').toLowerCase()}` : `${seen.size}:${x.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    parts,
    issues: unique,
    minorOnly: unique.length > 0 && unique.every((x) => x.kind === 'kapital' || x.kind === 'tanda_baca'),
  };
}

function describe(p: Exclude<DiffPart, { kind: 'same' }>): Issue {
  if (p.kind === 'replace') {
    const text =
      p.issue === 'typo'
        ? `"${p.from}" salah ketik, yang benar "${p.to}"`
        : p.issue === 'kapital'
          ? `"${p.from}" ditulis "${p.to}" (huruf besar/kecil)`
          : p.issue === 'bentuk'
            ? `"${p.from}" diubah bentuknya jadi "${p.to}"`
            : p.issue === 'tanda_baca'
              ? `"${p.from}" ditulis "${p.to}" (apostrof)`
          : `"${p.from}" diganti "${p.to}"`;
    return { kind: p.issue, from: p.from, to: p.to, text };
  }
  if (p.kind === 'missing') {
    const text =
      p.issue === 'tanda_baca'
        ? `Tambahkan tanda "${p.to}"`
        : p.issue === 'urutan'
          ? `"${p.to}" posisinya kurang tepat`
          : `Kurang kata "${p.to}"`;
    return { kind: p.issue, to: p.to, text };
  }
  const text =
    p.issue === 'tanda_baca'
      ? `Tanda "${p.from}" tidak perlu`
      : p.issue === 'urutan'
        ? `"${p.from}" posisinya kurang tepat`
        : `Hapus kata "${p.from}"`;
  return { kind: p.issue, from: p.from, text };
}
