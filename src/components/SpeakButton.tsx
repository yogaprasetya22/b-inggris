import { useState } from 'react';
import { Loader2, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { speakEnglish } from '@/utils/dom.ts';

interface SpeakButtonProps {
  text?: string;
  audioUrl?: string;
  speechRate?: number;
  label?: string;
  className?: string;
}

export function SpeakButton({
  text,
  audioUrl,
  speechRate = 1.0,
  label = 'Dengar',
  className = '',
}: SpeakButtonProps) {
  const [loading, setLoading] = useState(false);

  if (!text && !audioUrl) return null;

  async function handleSpeak(e: React.MouseEvent) {
    e.stopPropagation();
    if (loading) return;
    setLoading(true);
    try {
      await speakEnglish(text || '', speechRate, audioUrl);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={loading}
      className={className}
      title="Dengarkan pengucapan Bahasa Inggris"
      aria-label={label || 'Dengar'}
      onClick={handleSpeak}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Volume2 className="size-3.5" />}
      {label && <span>{label}</span>}
    </Button>
  );
}
