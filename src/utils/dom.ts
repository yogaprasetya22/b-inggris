let currentAudio: HTMLAudioElement | null = null;
let currentObjectUrl: string | null = null;
let currentFetchController: AbortController | null = null;
let activePlaybackId = 0;

export function escapeHtml(str: unknown): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(escapedLine: string): string {
  const codeTokens: string[] = [];
  let text = escapedLine.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(>])\*([^*\n]+)\*(?=[\s.,!?;:)<]|$)/g, '$1<em>$2</em>');

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_, i: string) => codeTokens[Number(i)] || '');
}

export function renderMarkdownToHtml(raw: unknown): string {
  const normalized = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  const lines = escapeHtml(normalized).split('\n');
  const htmlParts: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let listStart = 1;
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    htmlParts.push(`<p>${paraLines.map(renderInlineMarkdown).join('<br>')}</p>`);
    paraLines = [];
  };

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    htmlParts.push(
      `<${listType}${listType === 'ol' && listStart > 1 ? ` start="${listStart}"` : ''}>${listItems.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${listType}>`
    );
    listType = null;
    listItems = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }

    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    const olMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);

    if (ulMatch) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
    } else if (olMatch) {
      flushPara();
      if (listType && listType !== 'ol') flushList();
      // Nomor ditulis AI dipertahankan, walau dipisah paragraf ("2." tetap 2, bukan 1)
      if (listType !== 'ol') listStart = Number(olMatch[1]) || 1;
      listType = 'ol';
      listItems.push(olMatch[2]);
    } else if (headingMatch) {
      flushPara();
      flushList();
      htmlParts.push(`<p><strong>${renderInlineMarkdown(headingMatch[1])}</strong></p>`);
    } else {
      flushList();
      paraLines.push(trimmed);
    }
  }

  flushPara();
  flushList();

  return `<div class="md-content">${htmlParts.join('')}</div>`;
}

const clientAudioCache = new Map<string, Blob>();

function stopAllSpeech(): void {
  if (currentFetchController) {
    currentFetchController.abort();
    currentFetchController = null;
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.removeAttribute('src');
    currentAudio.load();
    currentAudio = null;
  }
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function fallbackSpeechSynthesis(text: string, rate = 1.0): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  window.speechSynthesis.speak(utterance);
}

async function fetchAudioBlob(url: string, playbackId: number): Promise<Blob | null> {
  const cached = clientAudioCache.get(url);
  if (cached) return cached;

  const controller = new AbortController();
  currentFetchController = controller;
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (playbackId !== activePlaybackId || !res.ok) return null;
    const blob = await res.blob();
    if (playbackId !== activePlaybackId || blob.size === 0) return null;
    if (clientAudioCache.size > 80) {
      const oldestKey = clientAudioCache.keys().next().value;
      if (oldestKey) clientAudioCache.delete(oldestKey);
    }
    clientAudioCache.set(url, blob);
    return blob;
  } catch {
    return null;
  } finally {
    if (currentFetchController === controller) {
      currentFetchController = null;
    }
  }
}

async function playAudioBlob(url: string, rate: number, playbackId: number): Promise<boolean> {
  const blob = await fetchAudioBlob(url, playbackId);
  if (!blob || playbackId !== activePlaybackId) return false;

  const objUrl = URL.createObjectURL(blob);
  currentObjectUrl = objUrl;
  const audio = new Audio(objUrl);
  audio.playbackRate = rate < 1 ? 0.85 : 1.0;
  currentAudio = audio;

  const cleanup = () => {
    if (currentAudio === audio) currentAudio = null;
    if (currentObjectUrl === objUrl) {
      URL.revokeObjectURL(objUrl);
      currentObjectUrl = null;
    }
  };

  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const settle = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    audio.onended = () => {
      cleanup();
      settle(true);
    };
    audio.onerror = () => {
      cleanup();
      settle(false);
    };
    audio
      .play()
      .then(() => settle(true))
      .catch(() => {
        cleanup();
        settle(false);
      });
  });
}

export async function speakEnglish(
  text: string,
  rate = 1.0,
  preferredAudioUrl?: string
): Promise<void> {
  const clean = String(text || '').replace(/\.\.\./g, '').replace(/\s*\/\s*/g, ', ').trim();
  if (!clean && !preferredAudioUrl) return;

  const playbackId = ++activePlaybackId;
  stopAllSpeech();

  if (preferredAudioUrl) {
    const playedPreferred = await playAudioBlob(preferredAudioUrl, rate, playbackId);
    if (playedPreferred || playbackId !== activePlaybackId) return;
  }

  if (clean) {
    const slowParam = rate < 1 ? '1' : '0';
    const ttsUrl = `/api/tts?text=${encodeURIComponent(clean)}&slow=${slowParam}`;
    const playedTts = await playAudioBlob(ttsUrl, rate, playbackId);
    if (playedTts || playbackId !== activePlaybackId) return;

    fallbackSpeechSynthesis(clean, rate);
  }
}
