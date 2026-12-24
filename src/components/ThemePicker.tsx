import { useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { THEMES, type ThemeId } from '@/utils/themes';

export interface ThemeStatus {
  theme: ThemeId;
  chosen: boolean;
  locked: boolean;
  reason: string;
}

const IDS = Object.keys(THEMES) as ThemeId[];

/** Pilihan tema di topbar. Terkunci selama kursus berjalan. */
export function ThemePicker({ status, onChange }: { status: ThemeStatus; onChange: (t: ThemeId) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (status.locked) {
    return (
      <span
        className="hidden h-8 items-center gap-1.5 rounded-lg border px-2 text-xs whitespace-nowrap text-muted-foreground sm:inline-flex"
        title={status.reason}
      >
        <Lock className="size-3.5" /> Tema: {THEMES[status.theme].label}
      </span>
    );
  }
  return (
    <select
      value={status.theme}
      disabled={busy}
      title="Tema contoh & soal latihan"
      onChange={async (e) => {
        setBusy(true);
        try {
          await onChange(e.target.value as ThemeId);
        } catch (err) {
          alert((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
      className="hidden h-8 rounded-lg border bg-card px-2 text-xs disabled:opacity-60 sm:block"
    >
      {IDS.map((id) => (
        <option key={id} value={id}>
          {busy && id === status.theme ? 'Menyiapkan soal…' : `Tema: ${THEMES[id].label}`}
        </option>
      ))}
    </select>
  );
}

/** Pilihan tema di awal kursus (sebelum soal pertama dijawab). */
export function ThemeOnboarding({ status, onChange }: { status: ThemeStatus; onChange: (t: ThemeId) => Promise<void> }) {
  const [picked, setPicked] = useState<ThemeId>(status.theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = !status.chosen && !status.locked;

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await onChange(picked);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open}>
      <DialogContent showCloseButton={false} className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Mau belajar dengan tema apa?</DialogTitle>
          <DialogDescription>
            Tata bahasanya sama, yang berganti contoh dan soalnya. Tema terkunci sampai semua pertemuan selesai, lalu bisa
            diganti untuk putaran berikutnya.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {IDS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setPicked(id)}
              className={cn(
                'rounded-lg border px-4 py-3 text-left transition-colors hover:bg-muted/60',
                picked === id && 'border-primary bg-primary/5'
              )}
            >
              <span className="block text-sm font-medium">{THEMES[id].label}</span>
              <span className="block text-xs text-muted-foreground">{THEMES[id].world}</span>
            </button>
          ))}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={confirm} disabled={busy} className="self-end">
          {busy && <Loader2 className="animate-spin" />}
          {busy ? 'Menyiapkan soal…' : `Mulai dengan tema ${THEMES[picked].label}`}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
