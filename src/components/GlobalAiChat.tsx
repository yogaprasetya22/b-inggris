import { useCallback, useEffect, useRef, useState } from 'react';
import { getStudentId } from '@/lib/student';
import { getUrlParam, setUrlParams, usePersistentState } from '@/lib/urlState';
import { Check, Copy, History, Maximize2, Minimize2, MessageCircleQuestion, Plus, Trash2, X } from 'lucide-react';
import { Composer } from '@/components/ui/composer';
import { SpeakButton } from '@/components/SpeakButton';
import { cn } from '@/lib/utils';
import { getSelectedModel } from '@/lib/aiModel.ts';
import { TypingMarkdown } from '@/components/TypingMarkdown';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  examples?: Array<{ en: string; id: string; note?: string }>;
  error?: boolean;
  /** Jawaban baru: tampil seperti sedang diketik */
  animate?: boolean;
}

interface Conversation {
  id: number;
  title: string;
  updatedAt: string;
  count: number;
}

const ACTIVE_KEY = 'dev-english-global-chat-active';
const LIST_KEY = 'dev-english-global-chat-list';
const FULL_KEY = 'dev-english-global-chat-full';

const SUGGESTIONS = [
  'Kenapa "Is the page working?" pakai "is the"?',
  'Bedanya "do" dan "does" kapan?',
  'Kapan pakai "a", "an", dan "the"?',
  'Cara bilang "fitur ini belum jalan" yang natural',
];

function timeLabel(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  if (days < 7) return `${days} hari lalu`;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

/**
 * Tanya AI global: tombol melayang di semua halaman + Ctrl/⌘ + J.
 * Modal besar ala aplikasi chat, bisa layar penuh. Riwayat tersimpan di browser.
 */
export function GlobalAiChat({ lessonTitle, speechRate }: { lessonTitle?: string; speechRate: number }) {
  const [open, setOpen] = useState(() => getUrlParam('chat') !== null);
  const [full, setFull] = useState(() => localStorage.getItem(FULL_KEY) === '1');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(() => Number(getUrlParam('chat')) || Number(localStorage.getItem(ACTIVE_KEY)) || null);
  const [showList, setShowList] = useState(() => localStorage.getItem(LIST_KEY) !== '0' && window.innerWidth >= 900);
  const [typingId, setTypingId] = useState('');
  const [input, setInput] = usePersistentState(`global-chat-draft:${getStudentId()}`, '');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Jendela terbuka + percakapan aktif ikut di URL (?chat=12 / ?chat=baru), supaya reload tetap di sini
  useEffect(() => setUrlParams({ chat: open ? activeId || 'baru' : null }), [open, activeId]);

  useEffect(() => {
    if (activeId) localStorage.setItem(ACTIVE_KEY, String(activeId));
    else localStorage.removeItem(ACTIVE_KEY);
  }, [activeId]);

  useEffect(() => {
    localStorage.setItem(LIST_KEY, showList ? '1' : '0');
  }, [showList]);

  const loadList = useCallback(async () => {
    try {
      const data = await (await fetch('/api/chats')).json();
      if (data.ok) setConversations(data.conversations);
    } catch {
      // server mati: biarkan daftar lama
    }
  }, []);

  const openConversation = useCallback(async (id: number | null) => {
    abortRef.current?.abort();
    setActiveId(id);
    setTypingId('');
    if (window.innerWidth < 900) setShowList(false);
    if (!id) {
      setMessages([]);
      return;
    }
    try {
      const res = await fetch(`/api/chats/${id}`);
      const data = await res.json();
      if (!data.ok) throw new Error();
      setMessages(data.messages);
    } catch {
      setActiveId(null);
      setMessages([]);
    }
  }, []);

  // Saat modal dibuka: muat daftar + percakapan terakhir
  useEffect(() => {
    if (!open) return;
    // Panaskan AI selagi siswa mengetik, supaya pertanyaan pertama tidak menunggu proses AI menyala
    void fetch('/api/ai-models/prewarm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: getSelectedModel() }),
    }).catch(() => {});
    void loadList();
    if (activeId && messages.length === 0) void openConversation(activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function removeConversation(id: number) {
    await fetch(`/api/chats/${id}`, { method: 'DELETE' }).catch(() => {});
    setConversations((c) => c.filter((x) => x.id !== id));
    if (id === activeId) void openConversation(null);
  }

  /** Ikuti teks yang sedang diketik, kecuali siswa sedang menggulir ke atas */
  const followTyping = useCallback(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    localStorage.setItem(FULL_KEY, full ? '1' : '0');
  }, [full]);

  // Ctrl/⌘ + J membuka/menutup, Esc menutup
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Kunci scroll halaman di belakang modal
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => {
      if (!window.matchMedia('(pointer: coarse)').matches) inputRef.current?.focus();
    }, 50);
    return () => {
      document.body.style.overflow = prev;
      clearTimeout(t);
    };
  }, [open]);

  // Gulir ke pesan terbaru
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, open]);

  const send = useCallback(
    async (text?: string) => {
      const question = (text ?? input).trim();
      if (!question || loading) return;
      const userMsg: ChatMessage = { id: `u${Date.now()}`, role: 'user', text: question };
      setMessages((m) => [...m, userMsg]);
      setInput('');
      setLoading(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await fetch('/api/global-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, conversationId: activeId, lessonTitle }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => {
          throw new Error('Server tidak bisa dihubungi. Muat ulang halaman, atau minta link terbaru.');
        });
        if (!res.ok || !data.ok) throw new Error(data.error || 'AI gagal menjawab');
        const answerId = data.answerId || `a${Date.now()}`;
        setMessages((m) => [
          ...m,
          { id: answerId, role: 'assistant', text: data.reply, examples: data.examples || [], animate: true },
        ]);
        setTypingId(answerId);
        if (data.conversationId && data.conversationId !== activeId) setActiveId(data.conversationId);
        void loadList();
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setMessages((m) => [...m, { id: `e${Date.now()}`, role: 'assistant', text: 'Dibatalkan.', error: true }]);
        } else {
          setMessages((m) => [
            ...m,
            { id: `e${Date.now()}`, role: 'assistant', text: (err as Error).message, error: true },
          ]);
        }
      } finally {
        setLoading(false);
        abortRef.current = null;
      }
    },
    [input, loading, activeId, lessonTitle, loadList]
  );

  async function copy(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopied(msg.id);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      // clipboard ditolak
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Tanya AI (Ctrl + J)"
        aria-label="Tanya AI"
        data-hide-scrolltop
        className={cn(
          'fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground shadow-lg transition-transform hover:scale-[1.03] sm:right-6 sm:bottom-6',
          open && 'hidden'
        )}
      >
        <MessageCircleQuestion className="size-5" />
        <span className="hidden sm:inline">Tanya AI</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 sm:p-4"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tanya AI"
            className={cn(
              'flex h-[100dvh] w-full flex-col overflow-hidden bg-background shadow-2xl',
              full ? 'sm:h-[100dvh] sm:rounded-none' : 'sm:h-[88vh] sm:max-w-6xl sm:rounded-2xl sm:border'
            )}
            style={full ? { position: 'fixed', inset: 0 } : undefined}
          >
            {/* Header */}
            <div className="flex items-center gap-2 border-b px-4 py-2.5">
              <button
                type="button"
                onClick={() => setShowList((v) => !v)}
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground',
                  showList && 'bg-muted text-foreground'
                )}
                title="Riwayat percakapan"
                aria-label="Riwayat percakapan"
              >
                <History className="size-4" />
              </button>
              <MessageCircleQuestion className="size-5 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">Tanya AI</div>
                <div className="truncate text-xs text-muted-foreground">
                  Tanya apa saja soal bahasa Inggris<span className="hidden sm:inline"> · Ctrl + J</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openConversation(null)}
                disabled={loading || messages.length === 0}
                className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                title="Chat baru"
              >
                <Plus className="size-4" />
                <span className="hidden sm:inline">Chat baru</span>
              </button>
              <button
                type="button"
                onClick={() => setFull((f) => !f)}
                className="hidden size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:flex"
                title={full ? 'Kecilkan' : 'Layar penuh'}
                aria-label={full ? 'Kecilkan' : 'Layar penuh'}
              >
                {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Tutup (Esc)"
                aria-label="Tutup"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="relative flex min-h-0 flex-1">
            {showList && (
              <aside className="absolute inset-y-0 left-0 z-10 flex w-72 max-w-[85%] flex-col border-r bg-card shadow-lg min-[900px]:static min-[900px]:w-64 min-[900px]:shadow-none">
                <div className="flex items-center justify-between px-3 pt-3 pb-2">
                  <span className="text-xs font-medium text-muted-foreground">Riwayat</span>
                  <button
                    type="button"
                    onClick={() => openConversation(null)}
                    className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Plus className="size-3.5" /> Baru
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
                  {conversations.length === 0 && (
                    <p className="px-2 py-2 text-xs text-muted-foreground">Belum ada percakapan</p>
                  )}
                  {conversations.map((c) => (
                    <div
                      key={c.id}
                      className={cn(
                        'group flex items-center gap-1 rounded-lg pr-1',
                        c.id === activeId ? 'bg-muted' : 'hover:bg-muted/60'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => openConversation(c.id)}
                        className="min-w-0 flex-1 px-2 py-2 text-left"
                      >
                        <div className="truncate text-sm">{c.title}</div>
                        <div className="text-[11px] text-muted-foreground">{timeLabel(c.updatedAt)}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeConversation(c.id)}
                        className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-background hover:text-destructive focus-visible:opacity-100 max-[899px]:opacity-60"
                        title="Hapus percakapan"
                        aria-label={`Hapus ${c.title}`}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </aside>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
            {/* Pesan */}
            <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain">
              <div className={cn('mx-auto flex w-full flex-col gap-5 px-4 py-5', full ? 'max-w-4xl' : 'max-w-3xl')}>
                {messages.length === 0 && (
                  <div className="flex flex-col items-center gap-4 py-10 text-center">
                    <div className="text-lg font-semibold">Mau tanya apa?</div>
                    <p className="max-w-md text-sm text-muted-foreground">
                      Grammar, arti kata, kenapa kalimat pakai bentuk tertentu, atau cara bilang sesuatu dalam bahasa
                      Inggris.
                    </p>
                    <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                      {SUGGESTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => send(s)}
                          className="rounded-xl border px-3 py-2.5 text-left text-sm hover:bg-muted/60"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
                        {msg.text}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="group flex flex-col gap-3">
                      <TypingMarkdown
                        text={msg.text}
                        animate={Boolean(msg.animate)}
                        className={cn('text-sm leading-relaxed sm:text-[15px]', msg.error && 'text-destructive')}
                        onProgress={followTyping}
                        onDone={() => {
                          setTypingId((t) => (t === msg.id ? '' : t));
                          setMessages((all) => all.map((m) => (m.id === msg.id ? { ...m, animate: false } : m)));
                          requestAnimationFrame(followTyping);
                        }}
                      />
                      {typingId !== msg.id && msg.examples && msg.examples.length > 0 && (
                        <div className="flex animate-in flex-col gap-2 duration-500 fade-in slide-in-from-bottom-1">
                          {msg.examples.map((ex) => (
                            <div
                              key={ex.en}
                              className="flex items-start justify-between gap-2 rounded-xl border bg-card px-3 py-2.5"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-[13px] font-medium">{ex.en}</div>
                                {ex.id && <div className="text-xs text-muted-foreground">{ex.id}</div>}
                                {ex.note && <div className="mt-1 text-xs text-muted-foreground">{ex.note}</div>}
                              </div>
                              <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
                            </div>
                          ))}
                        </div>
                      )}
                      {!msg.error && typingId !== msg.id && (
                        <div className="animate-in duration-300 fade-in">
                          <button
                            type="button"
                            onClick={() => copy(msg)}
                            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            {copied === msg.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                            {copied === msg.id ? 'Tersalin' : 'Salin'}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                )}

                {loading && (
                  <div className="flex items-center gap-1.5 py-1 text-sm text-muted-foreground">
                    <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.3s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.15s]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-current" />
                    <span className="ml-1">AI sedang berpikir</span>
                  </div>
                )}
              </div>
            </div>

            {/* Input */}
            <div className="border-t bg-background px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <div className={cn('mx-auto w-full', full ? 'max-w-4xl' : 'max-w-3xl')}>
                <Composer
                  ref={inputRef}
                  value={input}
                  onValueChange={setInput}
                  onSubmit={() => send()}
                  loading={loading}
                  onCancel={() => abortRef.current?.abort()}
                  maxLines={6}
                  placeholder="Tulis pertanyaanmu…"
                  aria-label="Pertanyaan untuk AI"
                  submitLabel="Kirim"
                  onKeyDown={(e) => {
                    // Esc tetap menutup; tombol lain jangan memicu shortcut halaman
                    if (e.key === 'Escape') setOpen(false);
                    e.stopPropagation();
                  }}
                />
              </div>
            </div>
            </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
