# VacTy Predict + IA

## Qué se implementó

- `src/lib/predecir.ts`: modelo estadístico local (regresión lineal sobre los últimos 15 minutos, R², aceleración, oscilaciones compatibles con aperturas y minutos estimados hasta el límite). **No usa IA generativa.**
- `src/components/Pronostico.tsx`: tarjeta “VacTy Predict” en el monitor, con nivel de riesgo, patrón, confianza, factores y recomendación. Incluye el botón **Explicar con IA**.
- `src/lib/ia.ts`: cliente opcional para Gemini, Mistral o un proxy propio. Devuelve un JSON con resumen, pasos, fuente, si requiere supervisor y aviso.
- `src/app/(tabs)/ajustes.tsx`: estado de la IA y botón **Probar conexión con IA**.
- El pronóstico funciona **sin conexión y sin clave**. La IA solo explica; nunca decide si una vacuna es segura o descartable.

## Variables de entorno

Crea `.env` a partir de `.env.example`. Expo solo inyecta variables que empiezan con `EXPO_PUBLIC_`.

```bash
# Recomendado: proxy propio
EXPO_PUBLIC_AI_PROXY_URL=https://tu-proxy.ejemplo.workers.dev

# Demo directa con Gemini
EXPO_PUBLIC_GEMINI_API_KEY=tu-clave-de-google-ai-studio
EXPO_PUBLIC_GEMINI_MODEL=gemini-3.8-flash

# Demo directa con Mistral
EXPO_PUBLIC_MISTRAL_API_KEY=tu-clave-de-mistral
EXPO_PUBLIC_MISTRAL_MODEL=mistral-small-latest
```

Prioridad: proxy > Gemini > Mistral. Si no hay ninguna, el botón de IA no aparece.

Después de cambiar `.env`, reinicia con caché limpia:

```bash
npx expo start --clear
```

Para un build de EAS, define las variables en el perfil de `eas.json` o como secretos de EAS. No subas `.env` al repositorio.

## Modo local de demostración

Con `EXPO_PUBLIC_MODO_LOCAL=1` en `.env`, la app **no habla con el backend**:

- **Login local**: cualquier DNI (mínimo 4 caracteres) y contraseña (mínimo 4) funcionan. Se guardan en el celular con `expo-secure-store`, igual que en el modo real.
- **Datos de ejemplo**: un termo `VAC-01` con rango 2–8 °C, tres vacunas y dos lotes.
- **Sensor simulado**: al entrar se generan 20 minutos de lecturas y luego una nueva cada 5 segundos. La curva sube despacio, se acelera pasados 10 minutos y deja dos aperturas del termo.
- **Servidor y vigilancia en segundo plano**: desactivados. Ajustes lo indica con el aviso ámbar.

Resultado esperado al abrir Monitor:

```
VacTy Predict · Riesgo alto
Posible salida de rango en ~8 min
Patrón de calentamiento · confianza 95% · 41 lecturas
• A 1.3 °C del límite superior.
• Tendencia +0.17 °C/min en 15 min.
• El calentamiento se está acelerando.
• 2 oscilaciones compatibles con aperturas del termo.
```

La curva cruza los 8 °C unos 7 minutos después de entrar: la predicción se cumple en vivo. Para repetir la demostración, cierra sesión y vuelve a entrar (o reinicia la app).

Quita `EXPO_PUBLIC_MODO_LOCAL` del `.env` y reinicia con `npx expo start --clear` para volver al servidor real.

## Estado verificado (30/11/2026)

Comprobado contra las claves reales de este proyecto:

| Proveedor | Clave | Modelo | Resultado |
|---|---|---|---|
| Gemini | válida | `gemini-3.8-flash` | OK |
| Gemini | válida | `gemini-3.5-flash-lite` | OK |
| Gemini | válida | `gemini-2.5-flash-lite` | OK |
| Gemini | válida | `gemini-2.5-flash` | 404 en esta clave |
| Mistral | válida | `mistral-small-latest` | 402: falta plan/saldo |

Mistral responde `402 billing_no_api_budget_configured`: la clave existe pero la cuenta no tiene plan activo, así que no se puede usar todavía. Como la prioridad es **proxy > Gemini > Mistral**, la app usará Gemini.

Si Gemini devuelve 503 (sobrecarga puntual), el código prueba el siguiente modelo de la cadena antes de fallar.

## Google AI Studio (Gemini)

1. Entra a https://aistudio.google.com/ y crea una API key.
2. En AI Studio, elige un modelo **Flash** que aparezca con nivel gratuito. En la página de precios actual los Flash de la generación 3.x tienen nivel gratuito; los Gemini 4 no.
3. Copia la clave en `EXPO_PUBLIC_GEMINI_API_KEY`.
4. El código intenta el modelo configurado y, si recibe 404 o 503, prueba `gemini-3.8-flash`, `gemini-3.5-flash-lite` y `gemini-2.5-flash-lite` como respaldo.
5. En el nivel gratuito, Google puede usar el contenido para mejorar sus productos. **No envíes datos reales de pacientes**; usa casos sintéticos.

Límites: hay cuota por minuto y por día. Si recibes 429, espera o cambia a Mistral.

## Mistral

1. Crea una cuenta en https://console.mistral.ai/ y una API key.
2. Usa el alias estable `mistral-small-latest` (o el modelo que tengas habilitado).
3. Copia la clave en `EXPO_PUBLIC_MISTRAL_API_KEY`.
4. El plan gratuito (“Experiment”) puede pedir verificación de teléfono y tiene límites de uso. Para una demo alcanza; para producción, revisa los términos.
5. Si recibes `402 You need a subscription to access this API`, la cuenta no tiene plan o saldo: la clave es válida pero no puede generar. Activa un plan en la consola o usa Gemini mientras tanto.

## Proxy recomendado

La clave nunca debería viajar dentro del APK. El proxy recibe `{ system, prompt, model }` y devuelve `{ text }`.

Contrato:

```json
{
  "system": "instrucciones del asistente",
  "prompt": "contexto y pronóstico en JSON",
  "model": "gemini-3.8-flash"
}
```

Respuesta:

```json
{
  "text": "{\"resumen\":\"...\",\"pasos\":[\"...\"],\"fuente\":\"...\",\"requiereSupervisor\":true,\"aviso\":\"...\"}"
}
```

`model` es opcional: si se omite (como hace la app), el proxy usa `gemini-3.5-flash-lite`.

### Proxy desplegado

```bash
EXPO_PUBLIC_AI_PROXY_URL=https://vacty-ia.vacty-ia-predict.workers.dev
```

Verificado: `HTTP 200` en ~1,3 s. El Worker prueba los modelos en cadena
(`gemini-3.5-flash-lite` → `gemini-2.5-flash-lite` → `gemini-3.8-flash`) dentro de
un presupuesto de 24 s, porque la app aborta a los 30 s. Si un modelo devuelve 503
por saturación, pasa al siguiente en lugar de fallar. Código en `proxy-ia/`.

Ejemplo mínimo para Cloudflare Workers:

```js
export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }
    if (req.method !== "POST")
      return new Response("Method not allowed", { status: 405 });

    const { system, prompt, model } = await req.json();
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model || "gemini-3.8-flash"}:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 800,
            responseMimeType: "application/json",
          },
        }),
      },
    );
    const data = await r.json();
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("");
    return new Response(JSON.stringify({ text }), {
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  },
};
```

En Cloudflare, guarda `GEMINI_API_KEY` como secreto del Worker (`wrangler secret put GEMINI_API_KEY`). Añade rate limit y no registres datos sensibles.

## Cómo verificar

1. `npx tsc --noEmit` y `npx expo lint`.
2. Abre la app en Ajustes → **Probar conexión con IA**.
3. En el monitor, espera a tener al menos 6 lecturas en 15 minutos o abre la app con historial del servidor.
4. Toca **Explicar con IA** y comprueba que:
   - responde en menos de 8 segundos;
   - devuelve pasos y una fuente genérica;
   - no declara la vacuna como segura ni descartable;
   - si falla, el pronóstico local sigue visible.

## Seguridad y alcance

- La IA **no** calcula el pronóstico ni inventa tiempos de conservación.
- No sustituye el protocolo ni la decisión del responsable de cadena de frío.
- Para producción: proxy, clave fuera del cliente, rate limit, logs mínimos y revisión de los protocolos con personal de salud.
