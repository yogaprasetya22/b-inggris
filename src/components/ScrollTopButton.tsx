import { useEffect, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Muncul setelah halaman digulir sejauh ini (px) */
const SHOW_AFTER = 600;

/** Tombol mengambang untuk kembali ke atas halaman */
export function ScrollTopButton() {
  const [scrolled, setScrolled] = useState(false);
  const [typing, setTyping] = useState(false);
  const [nearComposer, setNearComposer] = useState(false);
  // Sembunyikan saat mengetik atau saat kotak chat terlihat: jangan bersanding dengan tombol kirim
  const visible = scrolled && !typing && !nearComposer;

  useEffect(() => {
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target));
      setNearComposer(seen.size > 0);
    });
    const watch = () => document.querySelectorAll('[data-hide-scrolltop]').forEach((el) => io.observe(el));
    watch();
    // Panel tutor bisa muncul belakangan (ganti tab / soal)
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > SHOW_AFTER);
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio');
    const onFocusIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onFocusOut = () => setTyping(false);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  function toTop() {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }

  return (
    <button
      type="button"
      onClick={toTop}
      aria-label="Kembali ke atas"
      title="Kembali ke atas"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={cn(
        'fixed right-4 z-40 flex size-10 items-center justify-center rounded-full border bg-card/95 text-muted-foreground shadow-sm backdrop-blur-xs',
        'bottom-[calc(4.25rem+env(safe-area-inset-bottom))] sm:right-6 sm:bottom-20',
        'transition-[opacity,transform,color] duration-200 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-95',
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
      )}
    >
      <ChevronUp className="size-5" />
    </button>
  );
}
