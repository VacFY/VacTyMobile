import type { Pronostico } from './predecir';

// Capa de explicacion con IA generativa. Es opcional: el pronostico se calcula localmente
// en predecir.ts y la app funciona sin ninguna clave.
//
// Modos, en orden de prioridad:
// 1. Proxy propio (recomendado): EXPO_PUBLIC_AI_PROXY_URL. La clave vive en el servidor.
// 2. Gemini directo (solo demo): EXPO_PUBLIC_GEMINI_API_KEY.
// 3. Mistral directo (solo demo): EXPO_PUBLIC_MISTRAL_API_KEY.

export type ProveedorIA = 'gemini' | 'mistral' | 'proxy';

export type ConfigIA = {
  proveedor: ProveedorIA;
  modelo: string;
  proxyUrl?: string;
  clave?: string;
};

export type LoteIA = { vacuna: string; lote: string; vence: string; vvm?: string };

export type ContextoIA = {
  termo: string;
  vacunas: string[];
  min: number;
  max: number;
  temperatura: number | null;
  pronostico: Pronostico;
  lotes?: LoteIA[];
};

export type ExplicacionIA = {
  resumen: string;
  pasos: string[];
  fuente: string;
  requiereSupervisor: boolean;
  aviso: string;
  proveedor: ProveedorIA;
  modelo: string;
};

const limpio = (v: string | undefined) => (v && v.trim() ? v.trim() : '');

// Marca de que el modelo lo decide el proxy, no la app.
const MODELO_DEL_PROXY = 'configurado en el proxy';

export function configIA(): ConfigIA | null {
  const proxy = limpio(process.env.EXPO_PUBLIC_AI_PROXY_URL);
  if (proxy) {
    // Sin modelo explícito, el proxy elige y prueba varios en cadena.
    return { proveedor: 'proxy', modelo: limpio(process.env.EXPO_PUBLIC_AI_MODEL) || MODELO_DEL_PROXY, proxyUrl: proxy };
  }
  const gemini = limpio(process.env.EXPO_PUBLIC_GEMINI_API_KEY);
  if (gemini) {
    return { proveedor: 'gemini', modelo: limpio(process.env.EXPO_PUBLIC_GEMINI_MODEL) || 'gemini-3.8-flash', clave: gemini };
  }
  const mistral = limpio(process.env.EXPO_PUBLIC_MISTRAL_API_KEY);
  if (mistral) {
    return { proveedor: 'mistral', modelo: limpio(process.env.EXPO_PUBLIC_MISTRAL_MODEL) || 'mistral-small-latest', clave: mistral };
  }
  return null;
}

export function etiquetaIA(cfg: ConfigIA): string {
  const nombre = cfg.proveedor === 'gemini' ? 'Gemini' : cfg.proveedor === 'mistral' ? 'Mistral' : 'Proxy';
  // Con proxy sin modelo fijo la etiqueta queda corta: "Proxy".
  return cfg.modelo === MODELO_DEL_PROXY ? nombre : `${nombre} · ${cfg.modelo}`;
}

const AVISO_POR_DEFECTO =
  'La IA no decide si una vacuna es segura o descartable. Sigue el protocolo y consulta al responsable de cadena de frio.';

function construirPrompt(ctx: ContextoIA): { system: string; prompt: string } {
  const system = [
    'Eres un asistente de cadena de frio para puestos de salud rurales.',
    'Explicas un pronostico termico que ya calculo un modelo estadistico local. No recalculas ni inventas tiempos de conservacion.',
    'No declares una vacuna como segura ni como descartable: esa decision corresponde al protocolo y al responsable de cadena de frio.',
    'Responde en espanol simple, maximo 120 palabras, con pasos concretos y sin alarmismo.',
    'Devuelve SOLO un objeto JSON valido, sin markdown, con esta forma exacta:',
    '{"resumen": string, "pasos": string[], "fuente": string, "requiereSupervisor": boolean, "aviso": string}',
    'En "fuente" cita de forma generica el protocolo de cadena de frio del MINSA; no inventes numeros de seccion.',
  ].join(' ');
  const prompt = JSON.stringify(ctx, null, 2);
  return { system, prompt };
}

async function pedir(url: string, init: RequestInit, ms = 30_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function mensajeError(status: number, detalle: string): string {
  if (status === 401 || status === 403) return 'La clave de IA no es valida o no tiene permisos.';
  if (status === 402) return 'La cuenta del proveedor de IA no tiene plan o saldo activo. Revisa la facturacion o usa otro proveedor.';
  if (status === 404) return 'El modelo configurado no existe o ya no esta disponible.';
  if (status === 429) return 'Se agoto el limite gratuito de la IA. Espera un minuto o cambia de proveedor.';
  if (status >= 500) return 'El proveedor de IA no respondio. Intentalo de nuevo.';
  const corto = detalle.replace(/\s+/g, ' ').trim().slice(0, 160);
  return corto || `El proveedor de IA respondio ${status}.`;
}

function textoDe(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

// En React Native, abortar un fetch no siempre produce un AbortError: a veces es un
// Error con el texto "fetch request has been canceled". Hay que reconocer ambos.
function esCancelado(e: unknown): boolean {
  return e instanceof Error && (e.name === 'AbortError' || /cancel|abort/i.test(e.message));
}

function parsearExplicacion(texto: string, cfg: ConfigIA, requiereSupervisor: boolean): ExplicacionIA {
  const limpioTexto = texto.replace(/```json/gi, '').replace(/```/g, '').trim();
  const ini = limpioTexto.indexOf('{');
  const fin = limpioTexto.lastIndexOf('}');
  let obj: Record<string, unknown> | null = null;
  if (ini >= 0 && fin > ini) {
    try {
      const parsed: unknown = JSON.parse(limpioTexto.slice(ini, fin + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
    } catch {
      obj = null;
    }
  }

  const resumen = textoDe(obj?.resumen) || limpioTexto.slice(0, 500) || 'La IA no devolvio una explicacion.';
  const pasos = Array.isArray(obj?.pasos)
    ? obj.pasos.map(textoDe).filter((p) => p.length > 0).slice(0, 6)
    : [];
  const fuente = textoDe(obj?.fuente) || 'Protocolo de cadena de frio del MINSA.';
  const aviso = textoDe(obj?.aviso) || AVISO_POR_DEFECTO;
  const supervisor = typeof obj?.requiereSupervisor === 'boolean' ? obj.requiereSupervisor : requiereSupervisor;

  return { resumen, pasos, fuente, requiereSupervisor: supervisor, aviso, proveedor: cfg.proveedor, modelo: cfg.modelo };
}

async function conGemini(cfg: ConfigIA, system: string, prompt: string): Promise<{ texto: string; modelo: string }> {
  const clave = cfg.clave ?? '';
  const modelos = [...new Set([cfg.modelo, 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'])];
  let ultimo: Error | null = null;

  for (const modelo of modelos) {
    const r = await pedir(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${encodeURIComponent(clave)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 800, responseMimeType: 'application/json' },
        }),
      },
    );
    const cuerpo = await r.text();
    if (!r.ok) {
      ultimo = new Error(mensajeError(r.status, cuerpo));
      // 404: el modelo no existe para esta clave. 503: sobrecarga puntual del modelo;
      // conviene probar el siguiente antes de rendirse.
      if (r.status === 404 || r.status === 503) continue;
      throw ultimo;
    }
    let data: unknown;
    try {
      data = JSON.parse(cuerpo);
    } catch {
      throw new Error('Gemini devolvio una respuesta ilegible.');
    }
    const candidatos = (data as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates;
    const texto = (candidatos?.[0]?.content?.parts ?? []).map((p) => textoDe(p.text)).join('').trim();
    if (!texto) throw new Error('Gemini respondio vacio. Intentalo de nuevo.');
    return { texto, modelo };
  }

  throw ultimo ?? new Error('No se encontro un modelo de Gemini disponible.');
}

async function conMistral(cfg: ConfigIA, system: string, prompt: string): Promise<{ texto: string; modelo: string }> {
  const base = {
    model: cfg.modelo,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
    temperature: 0.2,
    max_tokens: 800,
  };
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.clave ?? ''}` };
  const url = 'https://api.mistral.ai/v1/chat/completions';

  let r = await pedir(url, { method: 'POST', headers, body: JSON.stringify({ ...base, response_format: { type: 'json_object' } }) });
  if (!r.ok && (r.status === 400 || r.status === 422)) {
    // Algunos modelos no aceptan response_format; se reintenta sin el.
    r = await pedir(url, { method: 'POST', headers, body: JSON.stringify(base) });
  }
  const cuerpo = await r.text();
  if (!r.ok) throw new Error(mensajeError(r.status, cuerpo));

  let data: unknown;
  try {
    data = JSON.parse(cuerpo);
  } catch {
    throw new Error('Mistral devolvio una respuesta ilegible.');
  }
  const eleccion = (data as { choices?: { message?: { content?: string } }[] }).choices?.[0];
  const texto = textoDe(eleccion?.message?.content);
  if (!texto) throw new Error('Mistral respondio vacio. Intentalo de nuevo.');
  return { texto, modelo: cfg.modelo };
}

async function conProxy(cfg: ConfigIA, system: string, prompt: string): Promise<{ texto: string; modelo: string }> {
  if (!cfg.proxyUrl) throw new Error('Falta EXPO_PUBLIC_AI_PROXY_URL.');
  const r = await pedir(cfg.proxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system, prompt, model: cfg.modelo === MODELO_DEL_PROXY ? undefined : cfg.modelo }),
  });
  const cuerpo = await r.text();
  if (!r.ok) throw new Error(mensajeError(r.status, cuerpo));

  try {
    const data = JSON.parse(cuerpo) as Record<string, unknown>;
    const texto = textoDe(data.text) || textoDe(data.texto) || textoDe(data.content) || textoDe(data.respuesta);
    if (texto) return { texto, modelo: cfg.modelo };
    // El proxy puede devolver ya el objeto ExplicacionIA.
    if (data.resumen) return { texto: cuerpo, modelo: cfg.modelo };
  } catch {
    // Respuesta en texto plano: sirve igual.
  }
  return { texto: cuerpo, modelo: cfg.modelo };
}

export async function explicarPronostico(ctx: ContextoIA): Promise<ExplicacionIA> {
  const cfg = configIA();
  if (!cfg) {
    throw new Error('La IA no esta configurada. Anade EXPO_PUBLIC_GEMINI_API_KEY, EXPO_PUBLIC_MISTRAL_API_KEY o EXPO_PUBLIC_AI_PROXY_URL.');
  }

  const { system, prompt } = construirPrompt(ctx);
  try {
    const { texto, modelo } = cfg.proveedor === 'gemini' ? await conGemini(cfg, system, prompt) : cfg.proveedor === 'mistral' ? await conMistral(cfg, system, prompt) : await conProxy(cfg, system, prompt);
    return parsearExplicacion(texto, { ...cfg, modelo }, ctx.pronostico.nivel === 'alto');
  } catch (e) {
    if (esCancelado(e)) {
      throw new Error('La IA tardó demasiado en responder. Revisa la conexión e inténtalo de nuevo.');
    }
    throw e;
  }
}

/** Prueba sintetica para comprobar la clave y el modelo desde Ajustes. */
export async function probarIA(): Promise<string> {
  const cfg = configIA();
  if (!cfg) throw new Error('Configura una clave de Gemini, Mistral o un proxy antes de probar.');
  const pronostico: Pronostico = {
    nivel: 'alto',
    causa: 'calor',
    patron: 'calentamiento',
    pendiente: 0.25,
    aceleracion: 0.05,
    minutosAlLimite: 1.6,
    confianza: 0.82,
    aperturas: 1,
    factores: ['Tendencia +0.25 °C/min en 15 min.', 'A 0.4 °C del limite superior.', 'Confianza 82% con 20 lecturas.'],
    recomendacion: 'Protege el termo del sol y verifica el cierre.',
    ventanaMin: 15,
    puntos: 20,
    temperatura: 7.6,
  };
  const t0 = Date.now();
  const r = await explicarPronostico({
    termo: 'Termo de prueba',
    vacunas: ['Antivariolica'],
    min: 2,
    max: 8,
    temperatura: 7.6,
    pronostico,
    lotes: [{ vacuna: 'Antivariolica', lote: 'DEMO-001', vence: '2027-01-31', vvm: 'utilizable' }],
  });
  if (!r.resumen) throw new Error('La IA respondió vacío. Inténtalo de nuevo.');
  const segundos = Math.max(1, Math.round((Date.now() - t0) / 1000));
  const nombre = cfg.proveedor === 'gemini' ? 'Gemini' : cfg.proveedor === 'mistral' ? 'Mistral' : 'el proxy';
  return `Conectado correctamente con ${nombre} · ${segundos} s`;
}
