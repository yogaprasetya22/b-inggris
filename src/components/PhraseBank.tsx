import { useEffect, useState } from 'react';
import { Loader2, Volume2 } from 'lucide-react';
import { speakEnglish } from '@/utils/dom';

interface Group {
  label: string;
  items: Array<{ en: string; id: string }>;
}

/** Bank potongan kalimat: tertutup dulu (coba ingat sendiri), klik potongan = tambah ke jawaban. */
export function PhraseBank({
  task,
  rule,
  onPick,
  collapseKey,
}: {
  task: string;
  rule?: string;
  onPick: (text: string) => void;
  /** Berubah = bank kata ditutup (mis. setelah jawaban dikirim) */
  collapseKey?: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; groups: Group[]; error?: string }>({
    status: 'idle',
    groups: [],
  });

  // Disiapkan diam-diam begitu soal tampil, supaya saat dibuka sudah siap (hasil disimpan server per soal)
  useEffect(() => {
    setOpen(false);
    if (task.trim().length < 8) return setState({ status: 'idle', groups: [] });
    const t = setTimeout(load, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task, rule]);

  useEffect(() => setOpen(false), [collapseKey]);

  function load() {
    setState({ status: 'loading', groups: [] });
    fetch('/api/phrase-bank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, rule }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) throw new Error(d.error);
        setState({ status: 'done', groups: d.groups });
      })
      .catch((err) => setState({ status: 'error', groups: [], error: err.message || 'Gagal memuat' }));
  }

  return (
    <details
      className="group rounded-lg border px-4 py-3 text-sm"
      open={open}
      onToggle={(e) => {
        const isOpen = (e.target as HTMLDetailsElement).open;
        setOpen(isOpen);
        if (isOpen && state.status === 'idle') load();
      }}
    >
      <summary className="cursor-pointer list-none text-muted-foreground select-none hover:text-foreground">
        <span className="group-open:hidden">Belum tahu kata-katanya? Buka bank kata</span>
        <span className="hidden group-open:inline">Bank kata · klik untuk menambah ke jawaban</span>
      </summary>
      {state.status === 'loading' && (
        <p className="mt-2 flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> AI menyiapkan potongan kalimat…
        </p>
      )}
      {state.status === 'error' && (
        <p className="mt-2 text-rose-600">
          {state.error}{' '}
          <button className="underline" onClick={load}>
            Coba lagi
          </button>
        </p>
      )}
      {state.groups.map((g) => (
        <div key={g.label} className="mt-3">
          <p className="text-xs font-semibold text-muted-foreground">{g.label}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {g.items.map((it) => (
              <span key={it.en} className="inline-flex items-center overflow-hidden rounded-lg border bg-background">
                <button
                  type="button"
                  onClick={() => onPick(it.en)}
                  className="px-2.5 py-1 text-left hover:bg-muted"
                  title="Tambahkan ke jawaban"
                >
                  <span className="font-medium">{it.en}</span>
                  {it.id && <span className="ml-1.5 text-xs text-muted-foreground">{it.id}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => speakEnglish(it.en)}
                  className="border-l px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Dengarkan"
                >
                  <Volume2 className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}

/** Gabung potongan ke jawaban: penyambung (but/and) dapat koma di depannya. */
export function appendPhrase(current: string, piece: string): string {
  const base = current.trim().replace(/[.!?]$/, '');
  if (!base) return piece.charAt(0).toUpperCase() + piece.slice(1);
  const joiner = /^(but|and|so|because)\b/i.test(piece) && !/^because/i.test(piece) ? ', ' : ' ';
  return `${base}${joiner}${piece}`;
}
