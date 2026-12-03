import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, Square } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ComposerProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  /** Label aksesibel tombol kirim, mis. "Periksa jawaban" */
  submitLabel?: string;
  /** Selama loading, tombol kirim berubah jadi tombol berhenti */
  onCancel?: () => void;
  maxLines?: number;
  /** Boleh kirim walau teks kosong (mis. hanya gambar) */
  allowEmpty?: boolean;
  /** Isi di atas kolom teks, mis. pratinjau gambar */
  top?: React.ReactNode;
  /** Alat di kiri baris bawah, mis. mode & format tutor */
  tools?: React.ReactNode;
  onPaste?: React.ClipboardEventHandler<HTMLTextAreaElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
  className?: string;
  'aria-label'?: string;
}

const isTouchDevice = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/**
 * Kotak input bergaya aplikasi chat AI.
 * Di HP, selama mengetik kotak menempel tepat di atas keyboard (fixed + mengikuti visualViewport),
 * sehingga halaman tidak perlu digeser dan tidak ada gerakan "turun lalu naik".
 */
export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
  {
    id,
    value,
    onValueChange,
    onSubmit,
    placeholder,
    disabled,
    loading,
    submitLabel = 'Kirim',
    onCancel,
    maxLines = 2,
    allowEmpty = false,
    top,
    tools,
    onPaste,
    onKeyDown,
    className,
    'aria-label': ariaLabel,
  },
  forwardedRef
) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(forwardedRef, () => textRef.current as HTMLTextAreaElement);

  const [scrollable, setScrollable] = useState(false);
  const [docked, setDocked] = useState(false);
  const [placeholderHeight, setPlaceholderHeight] = useState(0);
  const [lift, setLift] = useState(0);

  // Tinggi mengikuti isi, 1 → maxLines baris; dihitung sebelum digambar
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    if (!value) {
      el.style.height = '';
      setScrollable(false);
      return;
    }
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 20;
    const max = line * maxLines + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    el.style.height = '0px';
    const needed = el.scrollHeight;
    el.style.height = `${Math.min(needed, max)}px`;
    setScrollable(needed > max + 1);
  }, [value, maxLines]);

  // Saat menempel: ikuti posisi keyboard lewat visualViewport
  useEffect(() => {
    if (!docked) return;
    const vv = window.visualViewport;
    let frame = 0;
    const startHeight = vv ? vv.height : window.innerHeight;
    let keyboardSeen = false;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Jarak dari bawah layout viewport ke tepi atas keyboard (0 di Android: halaman ikut mengecil)
        const keyboard = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
        setLift(keyboard);
        // Keyboard ditutup tanpa melepas fokus (mis. tombol kembali Android) → lepaskan kotak
        const height = vv ? vv.height : window.innerHeight;
        if (height < startHeight - 120) keyboardSeen = true;
        else if (keyboardSeen && height >= startHeight - 40) textRef.current?.blur();
      });
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, [docked]);

  function handleFocus() {
    if (!isTouchDevice()) return;
    // Simpan tinggi asli supaya isi halaman di bawahnya tidak melompat saat kotak "lepas"
    setPlaceholderHeight(boxRef.current?.offsetHeight || 0);
    setDocked(true);
  }

  function handleBlur(e: React.FocusEvent<HTMLDivElement>) {
    // Fokus pindah ke elemen lain di dalam kotak (tombol kirim, pilihan format) → tetap menempel
    if (boxRef.current?.contains(e.relatedTarget as Node)) return;
    setDocked(false);
    setLift(0);
  }

  /**
   * Ketukan pertama di HP: fokus dipasang SETELAH jari diangkat, tanpa menggeser halaman.
   * preventDefault di touchend membatalkan klik susulan, jadi tidak ada klik "nyasar"
   * ke elemen lain saat kotak berpindah ke atas keyboard (penyebab fokus lepas terus).
   */
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  function handleTouchStart(e: React.TouchEvent<HTMLTextAreaElement>) {
    const t = e.touches[0];
    touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
  }
  function handleTouchEnd(e: React.TouchEvent<HTMLTextAreaElement>) {
    if (document.activeElement === textRef.current || disabled) return;
    // Jari menggeser halaman, bukan mengetuk → biarkan scroll seperti biasa
    const start = touchStart.current;
    const t = e.changedTouches[0];
    if (!start || !t || Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) return;
    e.preventDefault();
    textRef.current?.focus({ preventScroll: true });
  }

  const canSubmit = !disabled && !loading && (allowEmpty || value.trim().length > 0);

  const box = (
    <div
      ref={boxRef}
      data-composer
      data-hide-scrolltop
      onFocus={handleFocus}
      onBlur={handleBlur}
      style={docked ? { transform: `translateY(${-lift}px)` } : undefined}
      className={cn(
        'flex flex-col gap-1 rounded-3xl border bg-card px-3 pt-2 pb-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-foreground/25 focus-within:shadow-md',
        docked &&
          'fixed inset-x-2 bottom-2 z-50 pb-[max(0.5rem,env(safe-area-inset-bottom))] will-change-transform',
        className
      )}
    >
      {top}
      <textarea
        ref={textRef}
        id={id}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        onPaste={onPaste}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (e.defaultPrevented) return;
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSubmit) onSubmit();
          }
        }}
        className={cn(
          'w-full resize-none overscroll-contain bg-transparent px-1 py-1.5 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60',
          scrollable ? 'overflow-y-auto' : 'overflow-hidden'
        )}
      />
      <div className="flex items-center justify-between gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">{tools}</div>
        <button
          type="button"
          onClick={loading && onCancel ? onCancel : onSubmit}
          disabled={loading && onCancel ? false : !canSubmit}
          aria-label={loading && onCancel ? 'Batalkan' : submitLabel}
          title={loading && onCancel ? 'Batalkan' : submitLabel}
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[opacity,background-color] hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
        >
          {loading && onCancel ? (
            <Square className="size-3 fill-current" />
          ) : loading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowUp className="size-4" />
          )}
        </button>
      </div>
    </div>
  );

  // Struktur selalu sama (pengganti + kotak) supaya textarea tidak dibuat ulang dan fokusnya tidak hilang
  return (
    <>
      {/* Pengganti tempat kotak selama menempel di bawah, supaya layout tidak melompat */}
      <div style={{ height: docked ? placeholderHeight : 0 }} aria-hidden="true" />
      {box}
    </>
  );
});
