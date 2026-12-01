# Proxy de IA para VacTy

Un Cloudflare Worker de ~80 líneas que guarda la clave de Gemini **fuera del APK**.
La app solo conoce la URL pública del Worker.

Sin proxy, `EXPO_PUBLIC_GEMINI_API_KEY` viaja dentro del APK y cualquiera puede
extraerla. Con proxy, la clave vive como secreto del Worker.

## Contrato

La app ya está preparada: `src/lib/ia.ts` usa el proxy cuando existe
`EXPO_PUBLIC_AI_PROXY_URL`.

```http
POST https://vacty-ia.TU-SUBDOMINIO.workers.dev
Content-Type: application/json

{ "system": "instrucciones", "prompt": "contexto en JSON", "model": "gemini-3.8-flash" }
```

```json
{ "text": "{\"resumen\":\"...\",\"pasos\":[\"...\"],...}" }
```

## Puesta en marcha

Requisitos: cuenta gratuita en Cloudflare y Node instalado (ya lo tienes).

```powershell
cd proxy-ia
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

`wrangler secret put` te pide pegar la clave; no queda en ningún archivo.

Al terminar, Wrangler imprime la URL, con esta forma:

```
https://vacty-ia.tu-subdominio.workers.dev
```

## Conectarla a la app

En `.env` de la raíz del proyecto:

```bash
EXPO_PUBLIC_AI_PROXY_URL=https://vacty-ia.tu-subdominio.workers.dev
```

Y **borra** la clave directa, porque si no seguiría dentro del APK:

```bash
# EXPO_PUBLIC_GEMINI_API_KEY=...
```

Reinicia con `npx expo start --clear`. En Ajustes debe decir **Proxy**.

## Comprobar que funciona

```powershell
$body = '{"system":"Responde solo JSON","prompt":"{\"prueba\":true}","model":"gemini-3.8-flash"}'
Invoke-RestMethod -Method Post -Uri "https://vacty-ia.tu-subdominio.workers.dev" -ContentType application/json -Body $body
```

Debe devolver un objeto con `text`.

## Límites y seguridad

- Plan gratuito de Workers: 100 000 peticiones por día. De sobra: la app solo
  llama cuando alguien pulsa "Explicar con IA".
- La clave no aparece en el repositorio ni en el APK.
- El Worker solo acepta `POST` y valida el nombre del modelo.
- Si necesitas cortar abusos, en el panel de Cloudflare agrega una regla de
  **Rate limiting** sobre la ruta, o cambia el Worker para exigir una cabecera
  compartida.

## Alternativa: endpoint en el backend de Render

Si prefieres no tener un servicio aparte, el mismo contrato cabe en tu backend
Spring Boot. Añade un controlador que reciba `{ system, prompt, model }`, llame a
Gemini con la clave en `application.properties` (`ia.gemini.key=${GEMINI_API_KEY}`)
y devuelva `{ "text": ... }`. Ventaja: reutiliza la sesión que ya existe, así que
solo usuarios autenticados pueden gastar cuota. Requiere el repositorio real del
backend, que no está en esta máquina.
