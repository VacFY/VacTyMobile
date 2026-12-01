/**
 * Proxy de IA para VacTy.
 *
 * La app manda { system, prompt, model } y recibe { text }.
 * La clave de Gemini vive aquí, como secreto del Worker, nunca en el APK.
 *
 * Se prueban varios modelos en cadena: si uno está saturado (503) o ya no
 * existe (404), se pasa al siguiente dentro de un presupuesto de tiempo que
 * quepa en el límite de 30 s de la app.
 */

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_TEXTO = 6000;

// La app no manda modelo, así que este es el que se usa normalmente.
const MODELO_POR_DEFECTO = 'gemini-3.5-flash-lite';

// Orden de intento. Los "lite" responden en ~1,5 s y sobran para redactar.
const RESPALDO = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-3.8-flash'];

// La app aborta a los 30 s; dejamos margen para el viaje de vuelta.
const PRESUPUESTO_MS = 24_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const json = (datos, status = 200) =>
  new Response(JSON.stringify(datos), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });

function extraerTexto(cuerpo) {
  let data;
  try {
    data = JSON.parse(cuerpo);
  } catch {
    return '';
  }
  return (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

async function pedirGemini(clave, modelo, payload, ms) {
  const r = await fetch(`${GEMINI_BASE}/${modelo}:generateContent?key=${clave}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ms),
  });
  return { ok: r.ok, status: r.status, cuerpo: await r.text() };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'JSON inválido' }, 400);
    }

    const system = typeof body?.system === 'string' ? body.system.slice(0, MAX_TEXTO) : '';
    const prompt = typeof body?.prompt === 'string' ? body.prompt.slice(0, MAX_TEXTO) : '';
    if (!system || !prompt) return json({ error: 'Faltan system o prompt' }, 400);

    // Solo nombres de modelo válidos: evita que se use el proxy como pasarela arbitraria.
    const pedido =
      typeof body?.model === 'string' && /^[a-z0-9.-]{1,60}$/i.test(body.model) ? body.model : MODELO_POR_DEFECTO;

    if (!env.GEMINI_API_KEY) return json({ error: 'Falta el secreto GEMINI_API_KEY en el Worker' }, 500);

    const payload = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 800, responseMimeType: 'application/json' },
    };

    const inicio = Date.now();
    const intentos = [...new Set([pedido, MODELO_POR_DEFECTO, ...RESPALDO])];
    let ultimo = { error: 'El proveedor de IA no respondió' };

    for (const modelo of intentos) {
      const restante = PRESUPUESTO_MS - (Date.now() - inicio);
      if (restante < 3000) break;

      let r;
      try {
        r = await pedirGemini(env.GEMINI_API_KEY, modelo, payload, restante);
      } catch {
        // Tiempo agotado o corte de red: se intenta el siguiente modelo.
        ultimo = { error: 'El proveedor de IA tardó demasiado', modelo };
        continue;
      }

      if (r.ok) {
        const texto = extraerTexto(r.cuerpo);
        if (texto) return json({ text: texto, model: modelo });
        ultimo = { error: 'El proveedor respondió vacío', modelo };
        continue;
      }

      ultimo = { error: 'El proveedor de IA respondió con error', status: r.status, modelo, detalle: r.cuerpo.slice(0, 300) };

      // Clave inválida o petición mal formada: cambiar de modelo no lo arregla.
      if (r.status === 400 || r.status === 401 || r.status === 403) break;
    }

    return json(ultimo, 502);
  },
};
