/** Model AI pilihan siswa untuk tutor, disimpan per browser. Kosong = default server. */
const MODEL_KEY = 'dev-english-ai-model';

export interface AiModelFamily {
  id: string;
  label: string;
  efforts: string[];
}

export function getSelectedModel(): string {
  try {
    return localStorage.getItem(MODEL_KEY) || '';
  } catch {
    return '';
  }
}

export function setSelectedModel(model: string): void {
  try {
    if (model) localStorage.setItem(MODEL_KEY, model);
    else localStorage.removeItem(MODEL_KEY);
  } catch {
    // Storage diblokir: pilihan hanya berlaku sampai halaman ditutup
  }
  void fetch('/api/ai-models/prewarm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  }).catch(() => {});
}

export type ConnectorId = 'antigravity' | 'claude-code';

export interface AiConnector {
  id: ConnectorId;
  label: string;
  available: boolean;
  error?: string;
  families: AiModelFamily[];
}

/**
 * ID model yang dikirim ke server:
 * - Antigravity: "gemini-4-hydrogen-low"
 * - Claude Code: "claude-code:haiku:low"
 */
export function buildModelId(connector: ConnectorId, family: string, effort: string): string {
  return connector === 'claude-code' ? `claude-code:${family}:${effort}` : `${family}-${effort}`;
}

export function parseModelId(id: string): { connector: ConnectorId; family: string; effort: string } {
  if (id.startsWith('claude-code:')) {
    const [, family = '', effort = ''] = id.split(':');
    return { connector: 'claude-code', family, effort };
  }
  const m = id.match(/^(.+)-(low|medium|high|xhigh|max)$/);
  return m
    ? { connector: 'antigravity', family: m[1], effort: m[2] }
    : { connector: 'antigravity', family: id, effort: '' };
}
