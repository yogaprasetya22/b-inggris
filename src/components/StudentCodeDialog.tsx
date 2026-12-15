import { useState } from 'react';
import { Check, Copy, Loader2, LogOut } from 'lucide-react';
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
import { getAccount, getStudentId, logout, restoreStudent, startGoogleLogin } from '@/lib/student.ts';

export function StudentCodeDialog({
  open,
  onOpenChange,
  loginError = '',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loginError?: string;
}) {
  const code = getStudentId();
  const account = getAccount();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState('');

  async function google() {
    setGoogleLoading(true);
    setGoogleError('');
    const res = await startGoogleLogin();
    if (!res.ok) {
      setGoogleError(res.error || 'Login gagal');
      setGoogleLoading(false);
    }
  }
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
          <DialogTitle>Akun belajar</DialogTitle>
          <DialogDescription>
            {account
              ? 'Progresmu tersimpan di akun ini. Masuk dengan akun yang sama di perangkat lain untuk melanjutkan.'
              : 'Masuk dengan Google supaya pertemuan dan progresmu tersimpan dan bisa dilanjutkan di perangkat lain.'}
          </DialogDescription>
        </DialogHeader>

        {account ? (
          <div className="flex items-center gap-3 rounded-xl border p-3">
            {account.avatarUrl ? (
              <img src={account.avatarUrl} alt="" referrerPolicy="no-referrer" className="size-10 rounded-full" />
            ) : (
              <div className="flex size-10 items-center justify-center rounded-full bg-muted font-semibold">
                {(account.name || account.email || '?').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{account.name}</div>
              <div className="truncate text-xs text-muted-foreground">{account.email}</div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={logout} className="h-8 gap-1.5">
              <LogOut className="size-4" />
              Keluar
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button type="button" onClick={google} disabled={googleLoading} className="h-10 gap-2">
              {googleLoading ? <Loader2 className="size-4 animate-spin" /> : <GoogleIcon />}
              Masuk dengan Google
            </Button>
            {(googleError || loginError) && <p className="text-sm text-destructive">{googleError || loginError}</p>}
            <p className="text-xs text-muted-foreground">
              Login pertama: progres di perangkat ini otomatis ikut ke akunmu.
            </p>
          </div>
        )}

        <div className="border-t pt-4 text-sm font-medium">Kode belajar</div>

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

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path fill="#fff" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.4a4.6 4.6 0 0 1-2 3.03v2.5h3.24c1.9-1.75 2.96-4.33 2.96-7.34Z" />
      <path fill="#fff" opacity=".85" d="M12 22c2.7 0 4.97-.9 6.63-2.43l-3.24-2.5c-.9.6-2.04.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.58A10 10 0 0 0 12 22Z" />
      <path fill="#fff" opacity=".7" d="M6.4 13.91a6 6 0 0 1 0-3.82V7.51H3.06a10 10 0 0 0 0 8.98l3.34-2.58Z" />
      <path fill="#fff" opacity=".85" d="M12 5.97c1.47 0 2.79.5 3.83 1.5l2.87-2.88A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.51L6.4 10.1C7.19 7.73 9.4 5.97 12 5.97Z" />
    </svg>
  );
}
