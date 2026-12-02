// VacTy Intelligence en el backend (contrato: README de VacfyBackend, sección "VacTy Intelligence").
// El pronóstico, los hechos de los incidentes y las cifras de los informes los calcula el servidor.
// La IA (y su clave) viven solo en el servidor: la app nunca habla con un proveedor de IA.
import { conSesion, pedir } from './api';

const IA = '/api/v1/intelligence';
/** Las tareas con IA pueden tardar (el servidor espera hasta ~80 s antes de usar la plantilla). */
const ESPERA_IA_MS = 90_000;
const enc = encodeURIComponent;

function llamar<T>(base: string, ruta: string, init: RequestInit = {}, esperaMs?: number) {
  return conSesion(base, () => pedir<T>(base, ruta, init, esperaMs));
}

const post = (body?: unknown): RequestInit => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

// ---- Pronóstico
export type NivelRiesgo = 'BAJO' | 'MEDIO' | 'ALTO';
export type PatronPronostico = 'CALENTAMIENTO' | 'ENFRIAMIENTO' | 'OSCILACION' | 'ESTABLE' | 'SIN_DATOS';

/** approved=false: BORRADOR, todavía no lo aprobó el personal de salud. */
export type Procedimiento = { code: string; version: number; status: string; approved: boolean; title: string; text: string };

export type Prediccion = {
  contenedor: string;
  level: NivelRiesgo;
  pattern: PatronPronostico;
  cause: 'CALOR' | 'FRIO' | null;
  temperature: number | null;
  rangeMin: number;
  rangeMax: number;
  minutesToLimit: number | null;
  confidence: number;
  openings: number;
  factors: string[];
  /** false = no hay lecturas suficientes: el riesgo no puede estimarse. */
  estimable: boolean;
  outOfRange: boolean;
  quality: { points: number; spanSeconds: number; maxGapSeconds: number };
  computedAt: string;
  procedure: Procedimiento | null;
  disclaimer: string;
};

export type Explicacion = {
  contenedor: string;
  /** IA, o PLANTILLA si la IA no está disponible (apagada, sin presupuesto o falló). */
  generatedBy: 'IA' | 'PLANTILLA';
  summary: string;
  steps: string[];
  requiresSupervisor: boolean;
  level: NivelRiesgo;
  forecastComputedAt: string;
  procedure: Procedimiento | null;
  model: string | null;
  aiMessage: string | null;
  disclaimer: string;
};

export const obtenerPrediccion = (base: string, contenedor: string) => llamar<Prediccion>(base, `${IA}/predictions/${enc(contenedor)}`);

export const explicarPrediccion = (base: string, contenedor: string) =>
  llamar<Explicacion>(base, `${IA}/predictions/${enc(contenedor)}/explanation`, post(), ESPERA_IA_MS);

// ---- Incidentes
export type EstadoIncidente = 'ABIERTO' | 'EN_INVESTIGACION' | 'EN_REVISION' | 'REVISADO';
export type CausaIncidente = 'CALOR' | 'FRIO' | 'SIN_DATOS' | 'OTRO';

export type IncidenteResumen = {
  id: number;
  contenedor: string;
  alertId: number | null;
  cause: CausaIncidente;
  status: EstadoIncidente;
  startedAt: string;
  endedAt: string | null;
  minTemp: number | null;
  maxTemp: number | null;
  minutesOutOfRange: number | null;
  exposedLots: number | null;
  questionsAsked: number | null;
};

export type Pregunta = {
  id: number;
  factKey: string;
  text: string;
  answerType: 'SI_NO' | 'OPCION' | 'TEXTO';
  options: string[];
  reason: string | null;
  origin: 'IA' | 'BANCO';
  status: 'PENDIENTE' | 'RESPONDIDA';
  evidenceCode: string | null;
};

export type Evidencia = {
  code: string;
  kind: 'SENSOR' | 'ALERTA' | 'LOTE' | 'RESPUESTA' | 'ACCION' | 'NOTA';
  factKey: string | null;
  statement: string;
  value: string | null;
  observedAt: string | null;
  createdAt: string;
};

export type LoteExpuesto = {
  lotId: number;
  vaccine: string;
  lotNumber: string;
  expiryDate: string | null;
  lotRangeExceeded: boolean;
  sensitiveToCause: boolean;
};

export type Expediente = {
  incident: IncidenteResumen;
  rangeMin: number;
  rangeMax: number;
  facts: {
    points: number;
    min: number | null;
    max: number | null;
    maxAt: string | null;
    minutesOutOfRange: number;
    gaps: { from: string; to: string; seconds: number }[];
    gapThresholdSeconds: number;
    lots: LoteExpuesto[];
  } | null;
  evidence: Evidencia[];
  questions: Pregunta[];
  analysis: {
    version: number;
    generatedBy: 'IA' | 'PLANTILLA';
    hypotheses: { statement: string; supportingEvidence: string[]; contradictingEvidence: string[]; confidence: 'BAJA' | 'MEDIA' }[];
    contradictions: { description: string; evidence: string[] }[];
    unknowns: string[];
    timeline: { at: string | null; fact: string; evidence: string[] }[];
    sources: { fragmentId: string; citation: string }[];
    aiMessage: string | null;
    createdAt: string;
  } | null;
  review: { submittedAt: string | null; reviewedAt: string | null; notes: string | null };
  maxQuestions: number;
  disclaimer: string;
};

export type TurnoPreguntas = {
  questions: Pregunta[];
  finished: boolean;
  finishedReason: 'LIMITE_PREGUNTAS' | 'SIN_MAS_PREGUNTAS' | null;
  generatedBy: 'IA' | 'BANCO' | 'EXISTENTES' | null;
  aiMessage: string | null;
};

/** clientId: reenviar la misma respuesta (p. ej. tras perder la señal) no la duplica en el expediente. */
export type Respuesta = { questionId: number; answer: string; clientId: string; observedAt?: string };

export const listarIncidentes = (base: string, contenedor?: string) =>
  llamar<IncidenteResumen[]>(base, `${IA}/incidents${contenedor ? `?contenedor=${enc(contenedor)}` : ''}`);

export const obtenerExpediente = (base: string, id: number) => llamar<Expediente>(base, `${IA}/incidents/${id}`);

export const abrirIncidente = (base: string, alertId: number) => llamar<Expediente>(base, `${IA}/incidents`, post({ alertId }));

export const siguientesPreguntas = (base: string, id: number) =>
  llamar<TurnoPreguntas>(base, `${IA}/incidents/${id}/questions/next`, post(), ESPERA_IA_MS);

export const responderPreguntas = (base: string, id: number, answers: Respuesta[]) =>
  llamar<Expediente>(base, `${IA}/incidents/${id}/answers`, post({ answers }));

export const registrarEvidencia = (base: string, id: number, kind: 'ACCION' | 'NOTA', description: string, clientId: string, observedAt?: string) =>
  llamar<Expediente>(base, `${IA}/incidents/${id}/evidence`, post({ kind, description, clientId, observedAt }));

export const analizarIncidente = (base: string, id: number) =>
  llamar<Expediente>(base, `${IA}/incidents/${id}/analysis`, post(), ESPERA_IA_MS);

export const enviarARevision = (base: string, id: number) => llamar<Expediente>(base, `${IA}/incidents/${id}/submit`, post());

// ---- Jornadas e informes
export type Jornada = {
  id: number;
  contenedor: string;
  establecimiento: string;
  status: 'ABIERTA' | 'CERRADA';
  startedAt: string;
  endedAt: string | null;
  observaciones: string | null;
  doses: { vaccineId: number; doses: number }[];
  totalDoses: number;
};

export const listarJornadas = (base: string, contenedor: string) =>
  llamar<Jornada[]>(base, `/api/v1/jornadas?contenedor=${enc(contenedor)}`);

export const abrirJornada = (base: string, contenedor: string, establecimiento: string) =>
  llamar<Jornada>(base, '/api/v1/jornadas', post({ contenedor, establecimiento }));

export const cerrarJornada = (base: string, id: number, doses: { vaccineId: number; doses: number }[], observaciones: string) =>
  llamar<Jornada>(base, `/api/v1/jornadas/${id}/close`, { method: 'PATCH', body: JSON.stringify({ doses, observaciones }) });

export type Informe = {
  report: { id: number; contenedor: string; status: 'BORRADOR' | 'APROBADO'; currentVersion: number; periodFrom: string; periodTo: string };
  version: { version: number; generatedBy: string; aiMessage: string | null; createdAt: string };
  sections: { key: string; title: string; renderedText: string; generatedBy: 'IA' | 'PLANTILLA' | 'USUARIO' }[];
  metrics: Record<string, string>;
  pending: string[];
  disclaimer: string;
};

export const crearInformeJornada = (base: string, jornadaId: number) =>
  llamar<Informe>(base, `${IA}/reports`, post({ jornadaId }), ESPERA_IA_MS);

export const obtenerInforme = (base: string, id: number) => llamar<Informe>(base, `${IA}/reports/${id}`);

// ---- Utilidades
export function nuevoClientId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;
}

export const TEXTO_ESTADO: Record<EstadoIncidente, string> = {
  ABIERTO: 'Abierto',
  EN_INVESTIGACION: 'En investigación',
  EN_REVISION: 'En revisión',
  REVISADO: 'Revisado',
};

export const TEXTO_CAUSA: Record<CausaIncidente, string> = {
  CALOR: 'Calor',
  FRIO: 'Frío',
  SIN_DATOS: 'Sin datos del sensor',
  OTRO: 'Otro',
};

export const TEXTO_ORIGEN: Record<string, string> = {
  IA: 'Redactado con IA',
  PLANTILLA: 'Sin IA (plantilla)',
  BANCO: 'Banco de preguntas (sin IA)',
  USUARIO: 'Corregido por el personal',
  MIXTO: 'IA y plantilla',
};

// ---- Estado de la IA en el servidor
export type EstadoIA = {
  aiEnabled: boolean;
  model: string | null;
  reason: string | null;
  monthlyBudgetUsd: number | null;
  spentThisMonthUsd: number | null;
};

export const estadoIA = (base: string) => llamar<EstadoIA>(base, `${IA}/status`);

// ---- Los tres módulos de VacTy Intelligence, en el orden en que acompañan a la vacunación
export type ClaveModulo = 'predict' | 'incident' | 'report';

export type Modulo = {
  clave: ClaveModulo;
  paso: 1 | 2 | 3;
  momento: 'Antes' | 'Durante' | 'Después';
  nombre: string;
  /** La pregunta que responde, en palabras de quien vacuna. */
  pregunta: string;
};

export const MODULOS: Record<ClaveModulo, Modulo> = {
  predict: { clave: 'predict', paso: 1, momento: 'Antes', nombre: 'VacTy Predict', pregunta: '¿El termo va a salir de rango?' },
  incident: { clave: 'incident', paso: 2, momento: 'Durante', nombre: 'VacTy Incident', pregunta: '¿Qué pasó cuando salió de rango?' },
  report: { clave: 'report', paso: 3, momento: 'Después', nombre: 'VacTy Report', pregunta: '¿Cómo fue la jornada?' },
};

/** Frase principal del pronóstico de VacTy Predict (la misma en el Monitor y en Intelligence). */
export function titularPronostico(estimable: boolean, fuera: boolean, minutos: number | null, patron: string): string {
  if (!estimable) return 'Recolectando lecturas para pronosticar';
  if (fuera) return 'La temperatura ya está fuera de rango';
  if (minutos !== null && minutos <= 30) return `Posible salida de rango en ~${Math.max(1, Math.round(minutos))} min`;
  if (patron === 'CALENTAMIENTO') return 'Calentamiento progresivo';
  if (patron === 'ENFRIAMIENTO') return 'Enfriamiento progresivo';
  if (patron === 'OSCILACION') return 'Oscilaciones compatibles con aperturas';
  return 'Sin cambios de riesgo en los próximos minutos';
}
