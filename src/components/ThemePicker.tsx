import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { THEMES, type ThemeId } from '@/utils/themes';

/** Tema contoh & soal. Ganti tema = soal pertemuan yang belum dimulai dibuat ulang sesuai tema. */
export function ThemePicker({ theme, onChange }: { theme: ThemeId; onChange: (t: ThemeId) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="relative inline-flex items-center" title="Tema contoh & soal latihan">
      {busy && <Loader2 className="pointer-events-none absolute left-2.5 size-4 animate-spin text-muted-foreground" />}
      <select
        value={theme}
        disabled={busy}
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
        className="h-9 rounded-lg border bg-card px-3 text-sm disabled:opacity-60 data-[busy=true]:pl-8"
        data-busy={busy}
      >
        {(Object.keys(THEMES) as ThemeId[]).map((id) => (
          <option key={id} value={id}>
            {THEMES[id].emoji} {busy && id === theme ? 'Menyiapkan soal…' : `Tema: ${THEMES[id].label}`}
          </option>
        ))}
      </select>
    </label>
  );
}
