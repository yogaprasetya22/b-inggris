import { useState } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FIELD_CLASS } from '@/components/ui/auto-textarea';
import { getStudentId, restoreStudent } from '@/lib/student.ts';

export function StudentCodeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const code = getStudentId();
  const [copied, setCopied] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard ditolak browser: kode tetap terlihat untuk disalin manual
    }
  }

  async function restore() {
    if (!input.trim()) return;
    setLoading(true);
    setError('');
    const res = await restoreStudent(input);
    if (!res.ok) {
      setError(res.error || 'Kode tidak ditemukan');
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kode belajarmu</DialogTitle>
          <DialogDescription>
            Simpan kode ini. Masukkan di perangkat lain untuk melanjutkan progres yang sama.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <div className="flex h-9 flex-1 items-center rounded-lg border bg-muted/40 px-3 font-mono text-sm tracking-normal tabular-nums">
            {code || 'Belum terhubung'}
          </div>
          <Button type="button" variant="outline" onClick={copy} disabled={!code} className="h-9 gap-2">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            <span>{copied ? 'Tersalin' : 'Salin'}</span>
          </Button>
        </div>

        <div className="flex flex-col gap-2 border-t pt-4">
          <label htmlFor="restore-code" className="text-sm font-medium">
            Punya kode lain?
          </label>
          <div className="flex gap-2">
            <Input
              id="restore-code"
              value={input}
              onChange={(e) => setInput(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && restore()}
              placeholder="Contoh: KUCING-4821"
              className={`${FIELD_CLASS} h-9 font-mono`}
            />
            <Button type="button" onClick={restore} disabled={loading || !input.trim()} className="h-9 gap-2">
              {loading && <Loader2 className="size-4 animate-spin" />}
              <span>Pakai</span>
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <p className="text-xs text-muted-foreground">
            Progres di perangkat ini akan diganti dengan progres milik kode tersebut
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
