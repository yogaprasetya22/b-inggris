import { useEffect, useRef, useState } from 'react';
import { renderMarkdownToHtml } from '@/utils/dom.ts';

const CARET = 'ZZCARETZZ';

/** Tutup penanda markdown yang masih "terbuka" di potongan teks supaya tidak tampil mentah */
function closeOpenMarks(partial: string): string {
  let out = partial;
  const fences = (out.match(/```/g) || []).length;
  if (fences % 2) return out + CARET + '\n```';
  const ticks = (out.replace(/```/g, '').match(/`/g) || []).length;
  const bold = (out.match(/\*\*/g) || []).length;
  let tail = '';
  if (ticks % 2) tail += '`';
  if (bold % 2) tail += '**';
  // Bintang tunggal (miring) yang terbuka
  const singles = (out.replace(/\*\*/g, '').match(/\*/g) || []).length;
  if (singles % 2) tail = '*' + tail;
  // Baris kosong "**" di ujung (penanda baru mulai): sembunyikan dulu
  out = out.replace(/(\*{1,2}|`)$/, '');
  return out + CARET + tail;
}

/**
 * Teks AI muncul seperti sedang diketik: markdown langsung terformat, kursor berkedip,
 * kecepatan menyesuaikan panjang jawaban (jawaban panjang tetap selesai ±3 detik).
 */
export function TypingMarkdown({
  text,
  animate,
  className,
  onProgress,
  onDone,
}: {
  text: string;
  animate: boolean;
  className?: string;
  onProgress?: () => void;
  onDone?: () => void;
}) {
  const [shown, setShown] = useState(animate ? 0 : text.length);
  const doneRef = useRef(!animate);
  const skipRef = useRef(false);
  const progressRef = useRef(onProgress);
  const doneCb = useRef(onDone);
  progressRef.current = onProgress;
  doneCb.current = onDone;

  useEffect(() => {
    if (!animate) return;
    const duration = Math.min(3500, Math.max(700, text.length * 14));
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = skipRef.current ? 1 : Math.min(1, (now - start) / duration);
      // Sedikit melambat di akhir supaya halus
      const eased = 1 - Math.pow(1 - t, 1.6);
      let n = t >= 1 ? text.length : Math.round(text.length * eased);
      // Jangan potong di tengah kata
      if (n < text.length) {
        const space = text.indexOf(' ', n);
        n = space === -1 ? text.length : Math.min(space, n + 12);
      }
      setShown(n);
      progressRef.current?.();
      if (t < 1) frame = requestAnimationFrame(tick);
      else {
        doneRef.current = true;
        doneCb.current?.();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animate, text]);

  const typing = shown < text.length;
  const html = typing
    ? renderMarkdownToHtml(closeOpenMarks(text.slice(0, shown))).replace(CARET, '<span class="typing-caret"></span>')
    : renderMarkdownToHtml(text);

  return (
    <div
      className={className}
      onClick={() => {
        // Klik = tampilkan semuanya sekarang
        if (typing) skipRef.current = true;
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
