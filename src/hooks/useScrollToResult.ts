import { useEffect, useRef } from 'react';

/** Gulir ke elemen hasil setiap kali `trigger` berubah ke nilai baru (null/0/render pertama diabaikan). */
export function useScrollToResult<T extends HTMLElement = HTMLDivElement>(trigger: unknown) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!trigger) return;
    const t = setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [trigger]);
  return ref;
}
