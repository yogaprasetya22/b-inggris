/**
 * Bantuan keyboard di HP:
 * 1. iPhone/iPad tidak memperbesar halaman saat kolom difokus.
 * 2. Kolom yang sedang diketik selalu diletakkan tepat di atas keyboard.
 */
function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(el.type);
}

function isIOS(): boolean {
  const ua = navigator.userAgent;
  // iPadOS melapor sebagai Mac, bedakan lewat layar sentuh
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/**
 * iOS memperbesar halaman kalau teks kolom < 16px. maximum-scale=1 mencegah zoom saat fokus,
 * sedangkan pinch-zoom manual tetap bisa (iOS mengabaikan batas ini untuk pinch).
 * Tidak dipasang di Android, karena di sana batas ini mematikan pinch-zoom.
 */
function preventIOSFocusZoom(): void {
  if (!isIOS()) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (meta && !/maximum-scale/.test(meta.content)) meta.content += ', maximum-scale=1';
}

const GAP_ABOVE_KEYBOARD = 12;
const TOPBAR_SPACE = 72;
/** Keyboard dianggap selesai muncul kalau area terlihat tidak berubah selama ini */
const SETTLE_MS = 120;
/** Batas tunggu kalau browser tidak mengirim event resize (mis. keyboard sudah terbuka) */
const MAX_WAIT_MS = 900;

function visibleArea() {
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  return { top, bottom: top + (vv ? vv.height : window.innerHeight) };
}

/** Jarak geser supaya bagian bawah kolom tepat di atas keyboard (positif = halaman turun) */
function deltaToPin(el: HTMLElement): number {
  const { top, bottom } = visibleArea();
  const rect = el.getBoundingClientRect();
  let delta = rect.bottom - (bottom - GAP_ABOVE_KEYBOARD);
  // Kolom tinggi: jangan sampai bagian atasnya masuk ke balik topbar
  if (rect.top - delta < top + TOPBAR_SPACE) delta = rect.top - (top + TOPBAR_SPACE);
  return delta;
}

export function installMobileKeyboardHelper(): void {
  preventIOSFocusZoom();
  if (!window.matchMedia('(pointer: coarse)').matches) return;

  let settleTimer = 0;
  let maxTimer = 0;
  let target: HTMLElement | null = null;

  const pinNow = (smooth: boolean) => {
    const el = target;
    if (!el || document.activeElement !== el) return;
    // Geser hanya kalau kolom tertutup keyboard atau topbar; kolom yang sudah terlihat dibiarkan
    const { top, bottom } = visibleArea();
    const rect = el.getBoundingClientRect();
    const covered = rect.bottom > bottom - GAP_ABOVE_KEYBOARD || rect.top < top + TOPBAR_SPACE;
    if (!covered) return;
    const delta = deltaToPin(el);
    if (Math.abs(delta) > 4) window.scrollBy({ top: delta, behavior: smooth ? 'smooth' : 'auto' });
  };

  // Tunda sampai keyboard berhenti bergerak, lalu geser SEKALI dari posisi akhirnya
  const waitForStableViewport = () => {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      window.clearTimeout(maxTimer);
      pinNow(true);
    }, SETTLE_MS);
  };

  document.addEventListener('focusin', (e) => {
    const el = e.target as Element;
    // Composer menempel sendiri di atas keyboard; halaman tidak perlu digeser
    if (!isTextField(el) || el.closest('[data-composer]')) return;
    target = el;
    waitForStableViewport();
    window.clearTimeout(maxTimer);
    maxTimer = window.setTimeout(() => pinNow(true), MAX_WAIT_MS);
  });

  document.addEventListener('focusout', () => {
    window.clearTimeout(settleTimer);
    window.clearTimeout(maxTimer);
    target = null;
  });

  // Keyboard naik/turun → ukuran area terlihat berubah beberapa kali selama animasi
  window.visualViewport?.addEventListener('resize', () => {
    if (target) waitForStableViewport();
  });

  // Mengetik di textarea yang bertambah baris: koreksi hanya kalau kolom tertutup, tanpa animasi
  document.addEventListener('input', (e) => {
    const el = e.target as Element;
    if (!(el instanceof HTMLTextAreaElement) || el !== target) return;
    requestAnimationFrame(() => {
      const { bottom } = visibleArea();
      if (el.getBoundingClientRect().bottom > bottom - GAP_ABOVE_KEYBOARD) pinNow(false);
    });
  });
}
