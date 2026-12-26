import { useEffect, useMemo, useState } from 'react';
import { getStudentId } from '@/lib/student';
import { getUrlParam, setUrlParams, usePersistentState } from '@/lib/urlState';
import { ArrowRight, Check, Copy, Shuffle, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { appendPhrase, PhraseBank } from '@/components/PhraseBank';
import { CorrectionDiff, hasRealErrors } from '@/components/CorrectionDiff';
import { Composer } from '@/components/ui/composer';
import { Disclosure } from '@/components/ui/disclosure';
import { useScrollToResult } from '@/hooks/useScrollToResult';
import { FREE_TOPIC_KEY } from '@/components/DailyPlan';
import { cn } from '@/lib/utils';
import type { Lesson } from '@/types/dev-english';

type Verdict = 'benar' | 'kurang_natural' | 'salah';
interface FreeResult {
  verdict: Verdict;
  summary: string;
  corrected: string;
  natural: string;
  points: string[];
  alternatives: Array<{ en: string; id: string }>;
}
interface Task {
  key: string;
  source: string;
  title: string;
  rule: string;
  hint: string;
}
interface Attempt {
  sentence: string;
  result?: FreeResult;
  error?: string;
}

const VERDICT: Record<Verdict, { label: string; icon: typeof Check; cls: string }> = {
  benar: { label: 'Sudah benar', icon: Check, cls: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100' },
  kurang_natural: { label: 'Hampir, bisa lebih natural', icon: TriangleAlert, cls: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' },
  salah: { label: 'Masih ada yang salah', icon: X, cls: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100' },
};

const OWN_TOPIC = 'own';

/** Latihan Bebas tanpa skor: tulis kalimat sendiri, AI menilai benar / kurang natural / salah. */
export function FreeWriteTab({ lessons, currentLessonId }: { lessons: Lesson[]; currentLessonId: number }) {
  const tasks = useMemo<Task[]>(() => {
    const open = lessons.filter((l) => !l.locked);
    const ordered = [...open.filter((l) => l.id === currentLessonId), ...open.filter((l) => l.id !== currentLessonId)];
    return ordered.flatMap((l) =>
      (l.questions || [])
        .filter((q) => q.type === 'challenge')
        .map((q) => ({
          key: `${l.id}:${q.id}`,
          source: `${l.title.split(':')[0]}${q.caseTitle ? ` • ${q.caseTitle}` : ''}`,
          title: q.prompt.replace(/^Latihan bebas:\s*/i, ''),
          rule: q.instruction,
          hint: q.hint,
        }))
    );
  }, [lessons, currentLessonId]);

  // Dari Rapor "Latih di Bebas": buka dengan topik kelemahan itu
  const [initialTopic] = useState(() => {
    const t = localStorage.getItem(FREE_TOPIC_KEY) || '';
    localStorage.removeItem(FREE_TOPIC_KEY);
    return t;
  });
  // Soal yang dipilih ada di URL (?task=...), draf & riwayat di browser: reload kembali ke posisi yang sama
  const me = getStudentId();
  const [taskKey, setTaskKey] = useState<string>(
    () => (initialTopic ? OWN_TOPIC : getUrlParam('task')) || tasks[0]?.key || OWN_TOPIC,
  );
  // Soal dari URL/awal bisa basi (set soal berganti setelah data server datang): jatuh ke soal pertama
  const validKey = taskKey === OWN_TOPIC || tasks.some((t) => t.key === taskKey) ? taskKey : tasks[0]?.key || OWN_TOPIC;
  const [ownTopicSaved, setOwnTopic] = usePersistentState(`free-topic:${me}`, '');
  const ownTopic = ownTopicSaved;
  useEffect(() => {
    if (initialTopic) setOwnTopic(initialTopic);
  }, [initialTopic, setOwnTopic]);
  const [drafts, setDrafts] = usePersistentState<Record<string, string>>(`free-drafts:${me}`, {});
  const sentence = drafts[validKey] || '';
  const setSentence = (v: string | ((cur: string) => string)) =>
    setDrafts((d) => ({ ...d, [validKey]: typeof v === 'function' ? v(d[validKey] || '') : v }));
  const [loading, setLoading] = useState(false);
  const [submitCount, setSubmitCount] = useState(0);
  const [attempts, setAttempts] = usePersistentState<Record<string, Attempt[]>>(`free-attempts:${me}`, {});
  useEffect(() => setUrlParams({ task: validKey }), [validKey]);
  useEffect(() => () => setUrlParams({ task: null }), []);
  const resultRef = useScrollToResult(attempts);

  const task: Task =
    tasks.find((t) => t.key === validKey) || {
      key: OWN_TOPIC,
      source: 'Topik sendiri',
      title: ownTopic || 'Tulis kalimat apa saja',
      rule: '',
      hint: 'Mulai dari kalimat pendek: subjek + kata kerja + keterangan. Contoh: I fixed a bug yesterday.',
    };
  const history = attempts[task.key] || [];

  function pickTask(key: string) {
    setTaskKey(key);
  }

  function randomTask() {
    if (!tasks.length) return;
    const others = tasks.filter((t) => t.key !== validKey);
    pickTask((others[Math.floor(Math.random() * others.length)] || tasks[0]).key);
  }

  async function check() {
    const text = sentence.trim();
    if (!text || loading) return;
    setSubmitCount((n) => n + 1);
    setLoading(true);
    const key = task.key;
    const push = (a: Attempt) => setAttempts((all) => ({ ...all, [key]: [a, ...(all[key] || [])].slice(0, 10) }));
    try {
      const res = await fetch('/api/free-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: task.title, rule: task.rule, sentence: text }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Penilaian gagal');
      push({ sentence: text, result: data.result });
      setSentence('');
    } catch (err) {
      push({ sentence: text, error: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={validKey}
          onChange={(e) => pickTask(e.target.value)}
          className="h-10 w-full min-w-0 rounded-lg border bg-card px-3 text-sm sm:h-9 sm:w-auto sm:max-w-md sm:flex-1"
        >
          {tasks.map((t) => (
            <option key={t.key} value={t.key}>
              {t.source} — {t.title}
            </option>
          ))}
          <option value={OWN_TOPIC}>Topik sendiri</option>
        </select>
        <Button variant="outline" size="sm" onClick={randomTask} disabled={!tasks.length}>
          <Shuffle /> Soal acak
        </Button>
        <span className="hidden text-xs text-muted-foreground sm:inline">Tanpa skor, coba sebanyak apa pun</span>
      </div>

      <div className="rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Latihan Bebas</span> · {task.source}
        </p>
        {task.key === OWN_TOPIC ? (
          <input
            value={ownTopic}
            onChange={(e) => setOwnTopic(e.target.value)}
            placeholder="Mau nulis tentang apa? mis. pekerjaanku hari ini"
            className="mt-2 w-full border-b bg-transparent pb-1 text-lg font-bold outline-none placeholder:font-normal placeholder:text-muted-foreground"
          />
        ) : (
          <h3 className="mt-2 text-lg font-bold sm:text-xl">{task.title}</h3>
        )}
        {task.rule && <p className="mt-1 text-sm text-muted-foreground">{task.rule}</p>}

        <Disclosure key={task.key} className="mt-4" collapseKey={submitCount} closedLabel="Lihat petunjuk" openLabel="Petunjuk">
          <p className="mt-2">{task.hint}</p>
        </Disclosure>

        <div className="mt-3">
          <PhraseBank task={task.title} rule={task.rule} collapseKey={submitCount} onPick={(piece) => setSentence((cur) => appendPhrase(cur, piece))} />
        </div>

        <label className="mt-4 block text-xs font-medium text-muted-foreground">Kalimatmu</label>
        <Composer
          className="mt-1"
          value={sentence}
          onValueChange={setSentence}
          onSubmit={check}
          loading={loading}
          submitLabel="Nilai kalimatku"
          placeholder="Ketik kalimat dalam bahasa Inggris…"
          aria-label="Kalimatmu"
        />
      </div>

      <div ref={resultRef} className="scroll-mt-32" />
      {history.map((a, i) => (
        <AttemptCard key={history.length - i} attempt={a} latest={i === 0} onUse={(t) => setSentence(t)} />
      ))}

      {history.length > 0 && tasks.length > 0 && (
        <Button variant="ghost" className="self-start" onClick={randomTask}>
          Soal lain <ArrowRight />
        </Button>
      )}
    </div>
  );
}

function AttemptCard({ attempt, latest, onUse }: { attempt: Attempt; latest: boolean; onUse: (t: string) => void }) {
  const r = attempt.result;
  if (!r) {
    return (
      <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
        “{attempt.sentence}”: {attempt.error}
      </div>
    );
  }
  const v = VERDICT[r.verdict];
  const Icon = v.icon;
  const changed = !!r.corrected.trim() && r.corrected.trim() !== attempt.sentence.trim();
  const real = changed && hasRealErrors(attempt.sentence, r.corrected);
  // Poin yang hanya soal huruf besar / tanda baca tidak diulang di sini
  const points = r.points.filter((p) => !/huruf (besar|kapital)|kapital|tanda baca|titik di akhir/i.test(p));
  return (
    <div className={cn('rounded-2xl border bg-card p-5 shadow-xs', !latest && 'opacity-70')}>
      <div className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold', v.cls)}>
        <Icon className="size-4" /> {v.label}
      </div>
      {!real && (
        <p className="mt-3 font-mono text-sm text-muted-foreground">
          {attempt.sentence}
        </p>
      )}
      {r.summary && <p className="mt-2 text-sm">{r.summary}</p>}

      {changed && <CorrectionDiff className="mt-3" answer={attempt.sentence} correction={r.corrected} onUse={onUse} />}
      {r.natural && r.natural.trim() !== r.corrected.trim() && <Line label="Lebih natural" text={r.natural} onUse={onUse} />}

      {points.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          {points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}

      {r.alternatives.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium text-muted-foreground">Variasi lain yang juga benar</p>
          <ul className="mt-1 space-y-1.5">
            {r.alternatives.map((a, i) => (
              <li key={i} className="text-sm">
                <span className="font-medium">{a.en}</span>
                {a.id && <span className="text-muted-foreground"> · {a.id}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Line({ label, text, onUse }: { label: string; text: string; onUse: (t: string) => void }) {
  return (
    <div className="mt-3 flex items-start justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2">
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-medium">{text}</p>
      </div>
      <Button variant="ghost" size="sm" title="Salin ke kolom untuk diketik ulang" onClick={() => onUse(text)}>
        <Copy /> Pakai
      </Button>
    </div>
  );
}
