import type { Lectura, LoteServidor, Termo, Vacuna } from './api';

/**
 * Modo local de demostración.
 *
 * Con EXPO_PUBLIC_MODO_LOCAL=1 la app no habla con el backend:
 * - el login acepta cualquier DNI y contraseña (se guardan en el celular);
 * - termos, lotes y vacunas son datos de ejemplo;
 * - el sensor se simula con una curva de calentamiento que termina en excursión.
 *
 * Sirve para mostrar VacTy Predict y la explicación con IA sin red ni termo real.
 * Sin esa variable, todo funciona como siempre contra el servidor.
 */
const bandera = (process.env.EXPO_PUBLIC_MODO_LOCAL ?? '').trim().toLowerCase();
export const MODO_LOCAL = bandera === '1' || bandera === 'true' || bandera === 'si' || bandera === 'sí';

const vacuna = (
  id: number,
  name: string,
  freezeSensitive: boolean,
  heatSensitive: boolean,
  careProfileLabel: string,
  careInstructions: string[],
): Vacuna => ({
  id,
  name,
  minTemp: 2,
  maxTemp: 8,
  freezeSensitive,
  heatSensitive,
  careProfileLabel,
  careInstructions,
  verified: true,
});

export const VACUNAS_DEMO: Vacuna[] = [
  vacuna(1, 'Antivariólica', true, false, 'Sensible a la congelación', [
    'No congelar: pierde potencia de forma irreversible.',
    'Mantener entre 2 y 8 °C.',
  ]),
  vacuna(2, 'Pentavalente', true, false, 'Sensible a la congelación', [
    'No congelar.',
    'Mantener entre 2 y 8 °C y proteger de la luz.',
  ]),
  vacuna(3, 'Antiamarílica', false, true, 'Sensible al calor', [
    'Evitar temperaturas mayores a 8 °C.',
    'Usar dentro de las 6 horas tras reconstituir.',
  ]),
];

export const TERMOS_DEMO: Termo[] = [
  {
    contenedor: 'VAC-01',
    nombre: 'Termo de demostración',
    asignadoDesde: new Date().toISOString(),
    registrado: true,
    status: 'OK',
    temperatura: 6.8,
    humedad: 62,
    lastReadingAt: new Date().toISOString(),
    range: { minTemp: 2, maxTemp: 8, basedOn: 'LOTS', profileName: null, freezeSensitive: true, heatSensitive: false },
    activeLots: 2,
    expiredLots: 0,
    openAlerts: 0,
  },
];

export const LOTES_DEMO: LoteServidor[] = [
  {
    id: 1,
    contenedor: 'VAC-01',
    vaccine: VACUNAS_DEMO[0],
    lotNumber: 'AV-2401',
    expiryDate: '2027-03-31',
    vials: 10,
    doses: 100,
    status: 'ACTIVE',
  },
  {
    id: 2,
    contenedor: 'VAC-01',
    vaccine: VACUNAS_DEMO[1],
    lotNumber: 'PV-2407',
    expiryDate: '2027-08-31',
    vials: 6,
    doses: 60,
    status: 'ACTIVE',
  },
];

// ---- Sensor simulado -------------------------------------------------------
// Curva pensada para que el pronóstico tenga algo real que detectar:
// los primeros 10 minutos sube despacio (0,06 °C/min) y después se acelera
// (0,22 °C/min) hasta pasar el límite de 8 °C. Dos aperturas del termo dejan
// una subida y una bajada suave, que el modelo lee como oscilaciones.

const MINUTOS_HISTORIAL = 20;
const PASO_HISTORIAL_MS = 30_000;
const TECHO = 8.4;

let origen = 0;

const ruido = (amplitud: number) => (Math.random() * 2 - 1) * amplitud;

function temperaturaEn(min: number): number {
  const base = 4 + 0.06 * min + 0.15 * Math.max(0, min - 10);
  const apertura = (t: number) => (min >= t ? 0.6 * Math.exp(-(min - t) / 0.8) : 0);
  return Math.min(TECHO, base + apertura(8) + apertura(16));
}

const muestra = (min: number, ts: number): Lectura => ({
  temperatura: Number((temperaturaEn(min) + ruido(0.04)).toFixed(2)),
  humedad: Math.round(62 + ruido(3)),
  ts,
});

/** 20 minutos de lecturas ya pasadas, para pronosticar desde el primer segundo. */
export function historialDemo(ahora = Date.now()): Lectura[] {
  origen = ahora - MINUTOS_HISTORIAL * 60_000;
  const puntos: Lectura[] = [];
  for (let ts = origen; ts <= ahora; ts += PASO_HISTORIAL_MS) {
    puntos.push(muestra((ts - origen) / 60_000, ts));
  }
  return puntos;
}

/** Siguiente lectura del sensor simulado, sobre la misma curva. */
export function lecturaDemo(ahora = Date.now()): Lectura {
  if (!origen) origen = ahora - MINUTOS_HISTORIAL * 60_000;
  return muestra((ahora - origen) / 60_000, ahora);
}
