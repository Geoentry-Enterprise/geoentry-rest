export type AiProvider = 'ollama' | 'openai';

export interface AiProviderConfig {
  provider: AiProvider;
  url: string;
  model: string;
  apiKey?: string;
}

export interface AiDecision {
  confidence: number;
  actions: { deviceId: string; targetState: boolean; reason: string }[];
}

export interface AiRequest {
  url: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

/**
 * Lee la configuración del proveedor de IA.
 *
 *  AI_PROVIDER=ollama (por defecto)  -> OLLAMA_URL, OLLAMA_MODEL_NAME
 *  AI_PROVIDER=openai                -> cualquier API compatible con OpenAI (Groq, OpenRouter, Gemini...):
 *                                       AI_API_URL (…/chat/completions), AI_API_KEY, AI_MODEL_NAME
 */
export function resolveProviderConfig(
  get: (key: string) => string | undefined,
): AiProviderConfig {
  const provider: AiProvider =
    (get('AI_PROVIDER') ?? '').toLowerCase() === 'openai' ? 'openai' : 'ollama';

  if (provider === 'openai') {
    return {
      provider,
      url:
        get('AI_API_URL') ?? 'https://api.groq.com/openai/v1/chat/completions',
      model: get('AI_MODEL_NAME') ?? 'llama-3.1-8b-instant',
      apiKey: get('AI_API_KEY'),
    };
  }
  return {
    provider,
    url: get('OLLAMA_URL') ?? 'http://127.0.0.1:11434/api/generate',
    model: get('OLLAMA_MODEL_NAME') ?? 'llama3',
  };
}

export function buildRequest(cfg: AiProviderConfig, prompt: string): AiRequest {
  if (cfg.provider === 'openai') {
    return {
      url: cfg.url,
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: {
        model: cfg.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Eres el motor de decisiones de un sistema domótico. Responde ÚNICAMENTE con un objeto JSON válido.',
          },
          { role: 'user', content: prompt },
        ],
      },
    };
  }
  return {
    url: cfg.url,
    headers: { 'Content-Type': 'application/json' },
    body: {
      model: cfg.model,
      prompt,
      format: 'json',
      stream: false,
      options: { temperature: 0.2 },
    },
  };
}

/** Texto generado por el modelo, según el formato de respuesta de cada proveedor. */
export function extractText(
  provider: AiProvider,
  data: unknown,
): string | null {
  const d = data as {
    choices?: { message?: { content?: unknown } }[];
    response?: unknown;
  } | null;
  const text =
    provider === 'openai' ? d?.choices?.[0]?.message?.content : d?.response;
  return typeof text === 'string' ? text : null;
}

/**
 * Convierte la salida del modelo en una decisión válida, o null.
 * No se confía en el modelo: se comprueban tipos, se acota la confianza a [0,1]
 * y se descartan las acciones mal formadas.
 */
export function parseDecision(raw: string): AiDecision | null {
  const cleaned = raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const braces = cleaned.match(/\{[\s\S]*\}/);
    if (!braces) return null;
    try {
      parsed = JSON.parse(braces[0]);
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as { actions?: unknown; confidence?: unknown };
  if (!Array.isArray(obj.actions)) return null;
  const confidence = Number(obj.confidence);
  if (!Number.isFinite(confidence)) return null;

  const actions: AiDecision['actions'] = [];
  for (const item of obj.actions as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const a = item as {
      deviceId?: unknown;
      targetState?: unknown;
      reason?: unknown;
    };
    if (typeof a.deviceId !== 'string' || a.deviceId.length === 0) continue;
    if (typeof a.targetState !== 'boolean') continue;
    actions.push({
      deviceId: a.deviceId,
      targetState: a.targetState,
      reason: typeof a.reason === 'string' ? a.reason.slice(0, 300) : '',
    });
  }

  return { confidence: Math.min(1, Math.max(0, confidence)), actions };
}

/**
 * Los nombres de sensores los escribe el usuario y se insertan en el prompt:
 * se limpian para que no puedan inyectar instrucciones (saltos de línea, comillas, etc.).
 */
export function sanitizeDeviceName(name: unknown): string {
  return (typeof name === 'string' ? name : '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\p{L}\p{N} _\-.()]/gu, '')
    .trim()
    .slice(0, 40);
}
