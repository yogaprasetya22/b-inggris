import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** Panel bantuan yang bisa dibuka-tutup; menutup sendiri setiap `collapseKey` berubah (mis. setelah jawaban dikirim). */
export function Disclosure({
  closedLabel,
  openLabel,
  collapseKey,
  onOpen,
  className,
  children,
}: {
  closedLabel: React.ReactNode;
  openLabel: React.ReactNode;
  collapseKey?: unknown;
  onOpen?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [collapseKey]);
  return (
    <details
      className={cn('group rounded-lg border px-4 py-3 text-sm', className)}
      open={open}
      onToggle={(e) => {
        const isOpen = (e.target as HTMLDetailsElement).open;
        setOpen(isOpen);
        if (isOpen) onOpen?.();
      }}
    >
      <summary className="cursor-pointer list-none text-muted-foreground transition-colors select-none hover:text-foreground">
        <span className="group-open:hidden">{closedLabel}</span>
        <span className="hidden group-open:inline">{openLabel}</span>
      </summary>
      {children}
    </details>
  );
}
