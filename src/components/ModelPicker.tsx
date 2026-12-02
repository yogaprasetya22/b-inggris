import { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  type AiConnector,
  type ConnectorId,
  buildModelId,
  getSelectedModel,
  parseModelId,
  setSelectedModel,
} from '@/lib/aiModel.ts';

const EFFORT_LABELS: Record<string, string> = {
  low: 'Effort rendah · cepat',
  medium: 'Effort sedang',
  high: 'Effort tinggi',
  xhigh: 'Effort sangat tinggi',
  max: 'Effort maksimal',
};

/** Pilih connector CLI → model → effort untuk tutor. Generator soal tetap memakai default server. */
export function ModelPicker() {
  const [connectors, setConnectors] = useState<AiConnector[]>([]);
  const [model, setModel] = useState(getSelectedModel());
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/ai-models')
      .then((r) => r.json())
      .then((data: { ok: boolean; connectors?: AiConnector[]; defaultModel?: string }) => {
        const usable = (data.connectors || []).filter((c) => c.available && c.families.length);
        if (!active || !data.ok || usable.length === 0) throw new Error();
        setConnectors(usable);
        // Pilihan lama yang sudah tidak tersedia → kembali ke default server
        const ids = new Set(
          usable.flatMap((c) => c.families.flatMap((f) => f.efforts.map((e) => buildModelId(c.id, f.id, e))))
        );
        setModel((cur) => (cur && ids.has(cur) ? cur : data.defaultModel || ''));
      })
      .catch(() => active && setError(true));
    return () => {
      active = false;
    };
  }, []);

  if (error || connectors.length === 0) return null;

  const parsed = parseModelId(model);
  const connector = connectors.find((c) => c.id === parsed.connector) || connectors[0];
  const family = connector.families.find((f) => f.id === parsed.family) || connector.families[0];
  const effort = family.efforts.includes(parsed.effort) ? parsed.effort : family.efforts[0];

  function choose(nextConnector: ConnectorId, nextFamily: string, nextEffort: string) {
    const c = connectors.find((x) => x.id === nextConnector);
    if (!c) return;
    const f = c.families.find((x) => x.id === nextFamily) || c.families[0];
    // Effort yang tidak ada di model baru → pakai yang terendah
    const e = f.efforts.includes(nextEffort) ? nextEffort : f.efforts[0];
    const id = buildModelId(c.id, f.id, e);
    setModel(id);
    setSelectedModel(id);
  }

  return (
    <div
      className="flex items-center gap-1.5"
      title="AI untuk tutor. Effort lebih tinggi = jawaban lebih teliti tapi lebih lambat"
    >
      <Cpu className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      {connectors.length > 1 && (
        <Select value={connector.id} onValueChange={(v) => choose(v as ConnectorId, '', effort)}>
          <SelectTrigger size="sm" className="h-8 w-[130px] text-xs" aria-label="Connector AI">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {connectors.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs">
                  {c.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
      <Select value={family.id} onValueChange={(v) => choose(connector.id, v, effort)}>
        <SelectTrigger size="sm" className="h-8 w-[160px] text-xs" aria-label="Model AI">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {connector.families.map((f) => (
              <SelectItem key={f.id} value={f.id} className="text-xs">
                {f.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select value={effort} onValueChange={(v) => choose(connector.id, family.id, v)}>
        <SelectTrigger size="sm" className="h-8 w-[150px] text-xs" aria-label="Effort">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {family.efforts.map((e) => (
              <SelectItem key={e} value={e} className="text-xs">
                {EFFORT_LABELS[e] || e}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
