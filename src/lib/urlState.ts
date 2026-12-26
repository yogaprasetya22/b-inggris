import { useEffect, useState } from 'react';

/** Posisi belajar disimpan di URL (?p=5&tab=quiz&q=3&task=...&chat=12) supaya reload / bagikan link kembali ke tempat yang sama. */
export function getUrlParam(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key);
}

export function setUrlParams(params: Record<string, string | number | null | undefined>, opts: { push?: boolean } = {}): void {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') url.searchParams.delete(k);
    else url.searchParams.set(k, String(v));
  }
  const next = url.pathname + url.search + url.hash;
  if (next !== window.location.pathname + window.location.search + window.location.hash) {
    if (opts.push) history.pushState(null, '', next);
    else history.replaceState(history.state, '', next);
  }
}

/** useState yang ikut tersimpan di localStorage (draf, riwayat percobaan, dsb). */
export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch {
      // data rusak: pakai nilai awal
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // kuota penuh: abaikan
    }
  }, [key, value]);
  return [value, setValue] as const;
}
