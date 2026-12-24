import { useEffect, useState } from 'react';
import { BookMarked, BookOpen, KeyRound, Menu, PanelLeftClose, PanelLeftOpen, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ModelPicker } from '@/components/ModelPicker';
import { ThemePicker, type ThemeStatus } from '@/components/ThemePicker';
import type { ThemeId } from '@/utils/themes';
import { Progress } from '@/components/ui/progress';

interface TopbarProps {
  appTitle: string;
  appSubtitle: string;
  completedCount: number;
  totalLessons: number;
  xp: number;
  speechRate: number;
  focusMode: boolean;
  onToggleSpeechRate: () => void;
  onToggleFocusMode: () => void;
  onOpenHandbook: () => void;
  onOpenMobileLessons: () => void;
  onOpenMobileCheatSheet: () => void;
  onOpenTeacherModal: () => void;
  studentCode: string;
  accountName?: string;
  onOpenStudentCode: () => void;
  themeStatus: ThemeStatus | null;
  onChangeTheme: (t: ThemeId) => Promise<void>;
}

export function Topbar({
  appTitle,
  appSubtitle,
  completedCount,
  totalLessons,
  xp,
  speechRate,
  focusMode,
  onToggleSpeechRate,
  onToggleFocusMode,
  onOpenHandbook,
  onOpenMobileLessons,
  onOpenMobileCheatSheet,
  onOpenTeacherModal,
  studentCode,
  accountName = '',
  onOpenStudentCode,
  themeStatus,
  onChangeTheme,
}: TopbarProps) {
  const pct = totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0;

  // HP: header naik (sembunyi) saat scroll ke bawah, muncul lagi saat scroll ke atas
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 639px)');
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (!mobile.matches || y < 80) setHidden(false);
      else if (y > lastY + 6) setHidden(true);
      else if (y < lastY - 6) setHidden(false);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-30 flex flex-wrap items-center justify-between gap-x-3 min-[1360px]:flex-nowrap gap-y-2 border-b bg-card/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xs transition-transform duration-200 sm:px-6 sm:pt-3 ${
        hidden ? '-translate-y-full' : 'translate-y-0'
      }`}
    >
      {/* min-w-0 + flex-1: judul boleh menyusut supaya halaman tidak melebar di HP */}
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none min-[1360px]:min-w-28 min-[1360px]:flex-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="lg:hidden"
          aria-label="Buka Daftar Pertemuan"
          onClick={onOpenMobileLessons}
        >
          <Menu className="size-4" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-base font-semibold whitespace-nowrap text-foreground">
            {appTitle}
          </h1>
          {appSubtitle && (
            <p className="hidden truncate text-sm text-muted-foreground min-[1800px]:block">{appSubtitle}</p>
          )}
        </div>
        <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground tabular-nums sm:hidden">
          {xp} XP
        </span>
      </div>

      <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-wrap min-[1360px]:shrink-0 min-[1360px]:flex-nowrap">
        <div
          className="hidden items-center gap-2 px-2 sm:flex"
          title="Progres pertemuan selesai"
        >
          <span className="hidden text-xs font-medium text-muted-foreground min-[1800px]:inline">Progres</span>
          <Progress value={pct} className="h-1.5 w-20" />
          <span className="font-mono text-xs text-foreground tabular-nums">
            {completedCount}/{totalLessons}
          </span>
        </div>

        {themeStatus && <ThemePicker status={themeStatus} onChange={onChangeTheme} />}

        <div className="hidden md:flex">
          <ModelPicker />
        </div>

        <span className="hidden px-2 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums min-[1800px]:inline">{xp} XP</span>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 px-2 font-mono text-xs sm:px-3"
          title={accountName ? `Masuk sebagai ${accountName}` : 'Masuk dengan Google'}
          aria-label={`Kode belajar ${studentCode}`}
          onClick={onOpenStudentCode}
        >
          <KeyRound className="size-4 text-muted-foreground" />
          <span className="hidden max-w-32 truncate sm:inline">{accountName ? accountName.split(' ')[0] : 'Masuk'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5"
          title="Buka Buku Saku rumus cepat & kamus internet"
          onClick={onOpenHandbook}
        >
          <BookOpen className="size-4 text-muted-foreground" />
          <span className="hidden min-[1800px]:inline">Buku Saku</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5"
          title="Ubah kecepatan suara"
          onClick={onToggleSpeechRate}
        >
          <Volume2 className="size-4 text-muted-foreground" />
          <span className="hidden sm:inline">Suara</span>
          <span className="font-mono tabular-nums">{speechRate === 1.0 ? '1.0x' : '0.75x'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden h-8 gap-1.5 lg:inline-flex"
          title="Sembunyikan panel kiri dan kanan agar area belajar lebih lega"
          onClick={onToggleFocusMode}
        >
          {focusMode ? <PanelLeftOpen className="size-3.5" /> : <PanelLeftClose className="size-3.5" />}
          <span className="hidden min-[1800px]:inline">{focusMode ? 'Tampilkan panel' : 'Mode fokus'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 px-2 sm:px-3 xl:hidden"
          aria-label="Contekan"
          title="Contekan"
          onClick={onOpenMobileCheatSheet}
        >
          <BookMarked className="size-4 text-muted-foreground" />
          <span className="hidden sm:inline">Contekan</span>
        </Button>

        <Button type="button" size="sm" className="ml-auto h-8 sm:ml-0" onClick={onOpenTeacherModal}>
          <span className="sm:hidden">Kirim</span>
          <span className="hidden sm:inline">Kirim ke guru</span>
        </Button>
      </div>
    </header>
  );
}
