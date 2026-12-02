import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Tampilan yang sama untuk semua kolom isian di aplikasi */
export const FIELD_CLASS =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm leading-5 text-foreground outline-none ' +
  'placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15 ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

interface AutoTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'rows'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Enter (tanpa Shift) → dipanggil; Shift+Enter tetap membuat baris baru */
  onEnter?: () => void;
  /** Tinggi maksimal sebelum isi bisa digulir */
  maxLines?: number;
}

/**
 * Textarea yang tingginya mengikuti isi (1 → maxLines baris).
 * Tinggi dihitung sebelum layar digambar supaya halaman tidak ikut bergeser,
 * dan isi hanya bisa digulir kalau memang melebihi maxLines (mencegah "ghost scroll" di HP).
 */
export const AutoTextarea = forwardRef<HTMLTextAreaElement, AutoTextareaProps>(function AutoTextarea(
  { value, onValueChange, onEnter, maxLines = 2, className, onKeyDown, ...rest },
  forwardedRef
) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current as HTMLTextAreaElement);
  const [scrollable, setScrollable] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!value) {
      el.style.height = '';
      setScrollable(false);
      return;
    }
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 20;
    const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const max = line * maxLines + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + border;
    el.style.height = '0px';
    const needed = el.scrollHeight + border;
    el.style.height = `${Math.min(needed, max)}px`;
    setScrollable(needed > max + 1);
  }, [value, maxLines]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      autoComplete="off"
      onChange={(e) => onValueChange(e.target.value)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented) return;
        if (e.key === 'Enter' && !e.shiftKey && onEnter && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onEnter();
        }
      }}
      className={cn(
        FIELD_CLASS,
        'min-h-9 resize-none overscroll-contain',
        scrollable ? 'overflow-y-auto' : 'overflow-hidden',
        className
      )}
      {...rest}
    />
  );
});
