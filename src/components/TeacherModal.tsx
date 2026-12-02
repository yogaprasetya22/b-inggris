import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import type { Lesson, ProgressState } from '@/types/dev-english.ts';

export function buildTeacherReportText(lessons: Lesson[], progress: ProgressState): string {
  const lines = [
    'Tolong periksa hasil latihan DevEnglish saya (dev-english.db):',
    `Total XP: ${progress.xp || 0}`,
    '',
  ];

  for (const lesson of lessons) {
    const lp = progress.lessons?.[lesson.id];
    if (!lp || Object.keys(lp.answers || {}).length === 0) continue;
    lines.push(`${lesson.title} (${lp.score}/${lesson.questions.length})`);
    for (const q of lesson.questions) {
      const ans = lp.answers[q.id];
      if (!ans) continue;
      const status = ans.passed ? 'BENAR' : 'SALAH';
      lines.push(`- [${status}] "${q.prompt}" -> "${ans.userAnswer}"`);
    }
    lines.push('');
  }

  if (lines.length <= 3) {
    lines.push('Belum ada soal yang dikerjakan. Tolong pandu saya mulai Pertemuan 1.');
  } else {
    lines.push('Berikan koreksi untuk jawaban saya dan apakah saya siap lanjut ke pertemuan berikutnya.');
  }

  return lines.join('\n');
}

interface TeacherModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lessons: Lesson[];
  progress: ProgressState;
  syncStatus: string;
  onResync: () => Promise<boolean>;
}

export function TeacherModal({
  open,
  onOpenChange,
  lessons,
  progress,
  syncStatus,
  onResync,
}: TeacherModalProps) {
  const [reportText, setReportText] = useState('');
  const [copied, setCopied] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (open) {
      setReportText(buildTeacherReportText(lessons, progress));
      setCopied(false);
    }
  }, [open, lessons, progress]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  async function handleResync() {
    setSyncing(true);
    await onResync();
    setReportText(buildTeacherReportText(lessons, progress));
    setSyncing(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Kirim Hasil ke Guru (Antigravity)</DialogTitle>
          <DialogDescription>
            Semua jawabanmu otomatis tersimpan ke SQLite lokal (<code className="font-mono">dev-english.db</code>) dan bisa dibaca langsung lewat MCP.
          </DialogDescription>
        </DialogHeader>

        <Alert>
          <AlertDescription className="text-sm">{syncStatus}</AlertDescription>
        </Alert>

        <Textarea
          rows={10}
          value={reportText}
          onChange={(e) => setReportText(e.target.value)}
          className="max-h-[45dvh] min-h-40 overflow-y-auto font-mono text-xs leading-relaxed [field-sizing:fixed] sm:text-sm"
        />

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={handleResync} disabled={syncing} className="gap-2">
            <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>Simpan Ulang</span>
          </Button>
          <Button type="button" onClick={handleCopy} className="gap-2">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            <span>{copied ? 'Tersalin' : 'Salin Pesan'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
