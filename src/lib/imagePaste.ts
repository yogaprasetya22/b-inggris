/** Batas ukuran gambar yang dikirim ke tutor (sisi terpanjang) */
const MAX_SIDE = 1280;

/**
 * Ambil gambar dari event paste (screenshot, salin gambar dari web, dsb.)
 * lalu perkecil supaya ringan dikirim & disimpan.
 */
export async function imagesFromClipboard(e: React.ClipboardEvent): Promise<string[]> {
  const files = Array.from(e.clipboardData?.items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((f): f is File => Boolean(f));
  return Promise.all(files.map(shrinkImage));
}

export async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
      el.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; // PNG transparan → latar putih supaya teks tetap terbaca
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
