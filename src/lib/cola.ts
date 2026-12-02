// Cola sin conexión del expediente: respuestas y acciones que no se pudieron enviar se guardan en el celular y
// se reenvían al volver la señal. Cada una lleva su clientId, así que reenviarla nunca la duplica.
import { ApiError } from './api';
import { registrarEvidencia, responderPreguntas, type Respuesta } from './inteligencia';
import { cargar, guardar } from './storage';

const CLAVE = 'vacty.cola.incidentes';

export type Pendiente =
  | { tipo: 'respuestas'; incidentId: number; answers: Respuesta[] }
  | { tipo: 'evidencia'; incidentId: number; kind: 'ACCION' | 'NOTA'; description: string; clientId: string; observedAt: string };

/** true si el error es de red (sin señal o servidor caído): conviene guardar y reintentar. */
export const esSinConexion = (e: unknown) => !(e instanceof ApiError) || e.status >= 500;

export async function encolar(p: Pendiente): Promise<void> {
  const cola = await cargar<Pendiente[]>(CLAVE, []);
  await guardar(CLAVE, [...cola, p]);
}

export async function pendientesDe(incidentId: number): Promise<number> {
  const cola = await cargar<Pendiente[]>(CLAVE, []);
  return cola.filter((p) => p.incidentId === incidentId).length;
}

/**
 * Reenvía lo pendiente. Lo que el servidor rechaza (p. ej. el expediente ya está en revisión) se descarta para no
 * reintentarlo para siempre; lo que falla por red queda para la próxima vez. Devuelve cuántos se enviaron.
 */
export async function enviarCola(base: string): Promise<number> {
  const cola = await cargar<Pendiente[]>(CLAVE, []);
  if (cola.length === 0) return 0;
  const quedan: Pendiente[] = [];
  let enviados = 0;
  for (const p of cola) {
    try {
      if (p.tipo === 'respuestas') await responderPreguntas(base, p.incidentId, p.answers);
      else await registrarEvidencia(base, p.incidentId, p.kind, p.description, p.clientId, p.observedAt);
      enviados++;
    } catch (e) {
      if (esSinConexion(e)) quedan.push(p);
    }
  }
  await guardar(CLAVE, quedan);
  return enviados;
}
