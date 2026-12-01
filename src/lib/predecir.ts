import type { Causa } from './evaluar';
import type { PerfilVacuna } from './vacunas';

// VacTy Predict: modelo estadistico local, sin IA generativa.
// No promete "tiempo de conservacion": solo estima cuando la temperatura cruzaria un limite
// si mantiene la tendencia actual, y con que confianza. La IA generativa solo explica el resultado.

export type Patron = 'calentamiento' | 'enfriamiento' | 'oscilacion' | 'estable' | 'sin-datos';
export type NivelRiesgo = 'bajo' | 'medio' | 'alto';

export type Pronostico = {
  nivel: NivelRiesgo;
  causa: Causa;
  patron: Patron;
  /** Grados por minuto en la ventana reciente. */
  pendiente: number;
  /** Cambio de pendiente entre la primera y la segunda mitad de la ventana. */
  aceleracion: number;
  /** Minutos estimados hasta cruzar el limite, si la tendencia se mantiene. */
  minutosAlLimite: number | null;
  /** 0..1: cuanta evidencia respalda el pronostico. */
  confianza: number;
  /** Oscilaciones compatibles con aperturas del termo. */
  aperturas: number;
  factores: string[];
  recomendacion: string;
  ventanaMin: number;
  puntos: number;
  temperatura: number | null;
};

type Punto = { temperatura: number; ts: number };

const VENTANA_MIN = 15;
const MIN_PUNTOS = 6;
const MIN_SPAN_MS = 2 * 60_000;
const UMBRAL_CAMBIO = 0.12;
const PENDIENTE_MIN = 0.04;

function regresion(puntos: { x: number; y: number }[]): { pendiente: number; r2: number } {
  const n = puntos.length;
  if (n < 2) return { pendiente: 0, r2: 0 };
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of puntos) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
    syy += p.y * p.y;
  }
  const cov = sxy - (sx * sy) / n;
  const varX = sxx - (sx * sx) / n;
  const varY = syy - (sy * sy) / n;
  if (varX <= 0) return { pendiente: 0, r2: 0 };
  const pendiente = cov / varX;
  const r2 = varY > 0 ? (cov * cov) / (varX * varY) : 0;
  return { pendiente, r2: Math.max(0, Math.min(1, r2)) };
}

// Cada apertura del termo produce una subida y una bajada: dos cambios de signo.
function contarAperturas(puntos: Punto[]): number {
  let cambios = 0;
  let signoAnterior = 0;
  for (let i = 1; i < puntos.length; i++) {
    const delta = puntos[i].temperatura - puntos[i - 1].temperatura;
    if (Math.abs(delta) < UMBRAL_CAMBIO) continue;
    const signo = Math.sign(delta);
    if (signoAnterior !== 0 && signo !== signoAnterior) cambios++;
    signoAnterior = signo;
  }
  return Math.floor(cambios / 2);
}

function recomendar(p: Omit<Pronostico, 'recomendacion'>): string {
  if (p.patron === 'sin-datos') return 'Aun no hay lecturas suficientes para pronosticar. Manten el sensor encendido y espera unos minutos.';
  if (p.causa === 'frio' && p.nivel !== 'bajo') {
    return 'Revisa que los paquetes frios no esten en contacto directo con las vacunas. Separa los con material aislante y vuelve a medir.';
  }
  if (p.causa === 'calor' && p.nivel !== 'bajo') {
    return 'Protege el termo del sol, verifica que quede bien cerrado y revisa los paquetes frios. Si la temperatura sigue subiendo, muevelo a un lugar fresco.';
  }
  if (p.aperturas >= 2) {
    return 'Se detectaron varias oscilaciones compatibles con aperturas. Confirma el cierre y evita abrir el termo sin necesidad.';
  }
  return 'Sin senal de riesgo en los proximos minutos. Manten el termo cerrado y fuera del sol.';
}

function sinDatos(puntos: Punto[], motivo: string): Pronostico {
  const base: Omit<Pronostico, 'recomendacion'> = {
    nivel: 'bajo',
    causa: null,
    patron: 'sin-datos',
    pendiente: 0,
    aceleracion: 0,
    minutosAlLimite: null,
    confianza: 0,
    aperturas: 0,
    factores: [motivo],
    ventanaMin: VENTANA_MIN,
    puntos: puntos.length,
    temperatura: puntos.length ? puntos[puntos.length - 1].temperatura : null,
  };
  return { ...base, recomendacion: recomendar(base) };
}

export function pronosticar(historial: Punto[], perfil: PerfilVacuna, ahora = Date.now()): Pronostico {
  const desde = ahora - VENTANA_MIN * 60_000;
  const puntos = historial
    .filter((h) => Number.isFinite(h.temperatura) && h.ts >= desde)
    .sort((a, b) => a.ts - b.ts);

  if (puntos.length < MIN_PUNTOS) {
    return sinDatos(puntos, `Menos de ${MIN_PUNTOS} lecturas en los ultimos ${VENTANA_MIN} min.`);
  }
  const span = puntos[puntos.length - 1].ts - puntos[0].ts;
  if (span < MIN_SPAN_MS) {
    return sinDatos(puntos, 'Las lecturas abarcan muy poco tiempo para estimar una tendencia.');
  }

  const t0 = puntos[0].ts;
  const xy = puntos.map((h) => ({ x: (h.ts - t0) / 60_000, y: h.temperatura }));
  const { pendiente, r2 } = regresion(xy);

  const mitad = Math.max(2, Math.floor(xy.length / 2));
  const primera = regresion(xy.slice(0, mitad)).pendiente;
  const segunda = regresion(xy.slice(mitad)).pendiente;
  const aceleracion = segunda - primera;

  const aperturas = contarAperturas(puntos);
  const temperatura = puntos[puntos.length - 1].temperatura;
  const fuera = temperatura < perfil.min || temperatura > perfil.max;
  const causa: Causa = fuera
    ? temperatura < perfil.min
      ? 'frio'
      : 'calor'
    : pendiente > PENDIENTE_MIN
      ? 'calor'
      : pendiente < -PENDIENTE_MIN
        ? 'frio'
        : null;

  let minutosAlLimite: number | null = null;
  if (fuera) {
    minutosAlLimite = 0;
  } else if (pendiente > PENDIENTE_MIN && temperatura <= perfil.max) {
    minutosAlLimite = (perfil.max - temperatura) / pendiente;
  } else if (pendiente < -PENDIENTE_MIN && temperatura >= perfil.min) {
    minutosAlLimite = (temperatura - perfil.min) / -pendiente;
  }
  if (minutosAlLimite !== null && (!Number.isFinite(minutosAlLimite) || minutosAlLimite < 0)) {
    minutosAlLimite = null;
  }

  const patron: Patron =
    Math.abs(pendiente) >= PENDIENTE_MIN
      ? pendiente > 0
        ? 'calentamiento'
        : 'enfriamiento'
      : aperturas >= 1
        ? 'oscilacion'
        : 'estable';

  const muestras = Math.min(1, puntos.length / 16);
  const confianza =
    patron === 'oscilacion'
      ? Math.min(1, 0.35 + 0.5 * muestras)
      : Math.min(1, muestras * (0.3 + 0.7 * r2));

  const cerca = temperatura < perfil.min + perfil.margenFrio || temperatura > perfil.max - perfil.margenCalor;
  const cruceRapido = minutosAlLimite !== null && minutosAlLimite <= 10 && confianza >= 0.35;
  const cruceMedio = minutosAlLimite !== null && minutosAlLimite <= 25;
  const oscilacionRiesgo = aperturas >= 2 && (cerca || Math.abs(pendiente) >= PENDIENTE_MIN);

  let nivel: NivelRiesgo = 'bajo';
  if (fuera || cruceRapido || (oscilacionRiesgo && cerca)) nivel = 'alto';
  else if (cruceMedio || cerca || oscilacionRiesgo) nivel = 'medio';
  // Sin evidencia suficiente no se grita "alto" salvo que ya este fuera de rango.
  if (nivel === 'alto' && !fuera && confianza < 0.3) nivel = 'medio';

  const factores: string[] = [];
  if (fuera) {
    factores.push(`Temperatura ${temperatura.toFixed(1)} °C fuera del rango ${perfil.min}-${perfil.max} °C.`);
  } else {
    const distSuperior = perfil.max - temperatura;
    const distInferior = temperatura - perfil.min;
    const distancia = Math.min(distSuperior, distInferior);
    if (distancia <= 2) {
      factores.push(`A ${Math.max(0, distancia).toFixed(1)} °C del limite ${distSuperior <= distInferior ? 'superior' : 'inferior'}.`);
    }
  }
  if (Math.abs(pendiente) >= 0.02) {
    factores.push(`Tendencia ${pendiente > 0 ? '+' : ''}${pendiente.toFixed(2)} °C/min en ${VENTANA_MIN} min.`);
  }
  if (Math.abs(aceleracion) >= 0.08) {
    factores.push(`El ${aceleracion > 0 ? 'calentamiento' : 'enfriamiento'} se esta ${aceleracion > 0 ? 'acelerando' : 'frenando'}.`);
  }
  if (aperturas >= 1) {
    factores.push(`${aperturas} oscilacion(es) compatible(s) con aperturas del termo.`);
  }
  factores.push(`Confianza ${Math.round(confianza * 100)}% con ${puntos.length} lecturas.`);

  const base: Omit<Pronostico, 'recomendacion'> = {
    nivel,
    causa,
    patron,
    pendiente,
    aceleracion,
    minutosAlLimite,
    confianza,
    aperturas,
    factores: factores.slice(0, 4),
    ventanaMin: VENTANA_MIN,
    puntos: puntos.length,
    temperatura,
  };
  return { ...base, recomendacion: recomendar(base) };
}
