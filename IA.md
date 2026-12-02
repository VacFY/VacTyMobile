# VacTy Intelligence en la app móvil

La inteligencia de VacTy vive en el **backend** (módulo `intelligence` de VacfyBackend). La app solo consume sus
endpoints: **no tiene ninguna clave de IA** ni habla con un proveedor de IA. Los cálculos (pronóstico, hechos de los
incidentes, cifras de los informes) los hace el servidor con código; la IA solo explica, pregunta y redacta, y nunca
decide si una vacuna se usa o se descarta.

## Qué hace la app

La pestaña **Intelligence** (ícono de chispa) reúne los tres módulos, numerados en el orden en que acompañan a la
vacunación. Cada uno muestra su paso, su nombre y la pregunta que responde.

| Módulo | Pregunta | Dónde | Endpoints |
|---|---|---|---|
| **1 Antes · VacTy Predict** | ¿El termo va a salir de rango? | Intelligence (resumen en una línea) y **Monitor** (riesgo bajo, medio o alto, patrón, minutos al límite, procedimiento sugerido marcado como borrador si no está aprobado, y **Explicar el pronóstico**). El aviso preventivo `RISK_FORECAST` llega como "VacTy Predict · …", vibra corto y no usa la sirena | `GET /api/v1/intelligence/predictions/{termo}` cada 20 s, `POST …/explanation`, `/ws/alerts` |
| **2 Durante · VacTy Incident** | ¿Qué pasó cuando salió de rango? | Intelligence: incidentes por investigar, en revisión o todos. **Investigar con VacTy Incident** en las alertas de temperatura o sensor del Monitor abre el expediente: hechos calculados, lotes potencialmente expuestos, preguntas (Sí/No/No sé, opciones o texto), acciones, análisis con hipótesis **no confirmadas** y envío a revisión | `/incidents`, `/incidents/{id}`, `/questions/next`, `/answers`, `/evidence`, `/analysis`, `/submit` |
| **3 Después · VacTy Report** | ¿Cómo fue la jornada? | Intelligence y Monitor → **Jornada**: abrirla, contar las dosis por vacuna, cerrarla y generar su informe. **Informe**: cifras del sistema, secciones y pendientes (se corrige y se aprueba en el panel web) | `/api/v1/jornadas`, `POST /api/v1/intelligence/reports`, `GET …/reports/{id}` |

En **Ajustes → VacTy Intelligence** se ve si la IA está activa en el servidor y con qué modelo; el supervisor ve además
el gasto del mes (`GET /api/v1/intelligence/status`).

## Sin conexión o sin IA

- **Sin IA en el servidor** (apagada, sin presupuesto o falló): todo sigue funcionando con plantillas. La app muestra
  "Sin IA (plantilla)" y el motivo.
- **Sin servidor**: el pronóstico se calcula en el celular con el mismo algoritmo (`src/lib/predecir.ts`) y lo indica
  ("Calculado en el celular"). La explicación necesita el servidor.
- **Sin señal en un incidente**: las respuestas y acciones se guardan en el celular (`src/lib/cola.ts`) y se reenvían
  solas al volver la conexión. Cada una lleva un `clientId`, así que reenviarla nunca la duplica. El último expediente
  abierto queda guardado para consultarlo sin conexión.
- Las alertas de temperatura y el monitoreo en segundo plano no dependen de la IA.

## Modo local de demostración

Con `EXPO_PUBLIC_MODO_LOCAL=1` la app no habla con el backend: el pronóstico se calcula en el celular y las pantallas
de incidentes, jornadas e informes indican que necesitan el servidor.

## Qué se retiró

- `src/lib/ia.ts` (Gemini o Mistral directo desde la app, o el proxy de Cloudflare) y las variables
  `EXPO_PUBLIC_GEMINI_*`, `EXPO_PUBLIC_MISTRAL_*` y `EXPO_PUBLIC_AI_PROXY_URL` (también de `eas.json`).
- La carpeta `proxy-ia/` (Worker de Cloudflare con la clave de Gemini). **Pendiente fuera del código:** borrar el Worker
  `vacty-ia` en Cloudflare y revocar esa clave de Gemini: su URL estuvo dentro de los APK, sin autenticación.

## Cómo verificar

1. `npx tsc --noEmit` y `npx expo lint`.
2. Con el backend nuevo, abre Ajustes: debe decir "Activa · claude-opus-5-5" (o "Apagada" y el motivo).
3. En el Monitor, espera unos minutos de lecturas y toca **Explicar el pronóstico** (VacTy Predict).
4. Publica 3 lecturas fuera de rango: la alerta trae **Investigar con VacTy Incident**; responde las preguntas, pide el
   análisis y envía el expediente a revisión. El incidente aparece en la pestaña Intelligence.
5. Abre y cierra una jornada y genera su informe (VacTy Report).
