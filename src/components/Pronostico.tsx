import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { avisar } from '../lib/aviso';
import { estadoDe } from '../lib/evaluar';
import { useVacty } from '../lib/estado';
import { configIA, etiquetaIA, explicarPronostico, type ExplicacionIA } from '../lib/ia';
import { pronosticar, type NivelRiesgo, type Patron, type Pronostico as PronosticoCalc } from '../lib/predecir';
import { F, useTema, type EstadoColor } from '../lib/theme';
import type { PerfilVacuna } from '../lib/vacunas';
import { Boton, Divisor, T, type IconName } from './ui';

type Props = {
  perfil: PerfilVacuna;
  lectura: { temperatura: number; ts: number } | null;
  historial: { temperatura: number; ts: number }[];
};

/**
 * Huella del pronóstico que se envió a la IA. Sirve para saber si la explicación
 * sigue correspondiendo a los datos actuales. Ignora los cambios pequeños: el
 * sensor varía ±0,04 °C y menos de 2 min no cambian lo que hay que hacer.
 */
function huella(q: PronosticoCalc): string {
  const minutos = q.minutosAlLimite === null ? 'sin-limite' : Math.round(q.minutosAlLimite / 2);
  return `${q.nivel}|${q.patron}|${minutos}`;
}

const META: Record<NivelRiesgo, { texto: string; color: EstadoColor; icono: IconName }> = {
  bajo: { texto: 'Riesgo bajo', color: 'ok', icono: 'shield-checkmark' },
  medio: { texto: 'Riesgo medio', color: 'precaucion', icono: 'warning' },
  alto: { texto: 'Riesgo alto', color: 'alerta', icono: 'alert-circle' },
};

const PATRON: Record<Patron, string> = {
  calentamiento: 'Patron de calentamiento',
  enfriamiento: 'Patron de enfriamiento',
  oscilacion: 'Patron de oscilaciones',
  estable: 'Patron estable',
  'sin-datos': 'Sin datos suficientes',
};

function titular(p: PronosticoCalc): string {
  if (p.patron === 'sin-datos') return 'Recolectando lecturas para pronosticar';
  if (p.causa && p.minutosAlLimite === 0) return 'La temperatura ya esta fuera de rango';
  if (p.minutosAlLimite !== null && p.minutosAlLimite <= 30) {
    return `Posible salida de rango en ~${Math.max(1, Math.round(p.minutosAlLimite))} min`;
  }
  if (p.patron === 'calentamiento') return 'Calentamiento progresivo';
  if (p.patron === 'enfriamiento') return 'Enfriamiento progresivo';
  if (p.patron === 'oscilacion') return 'Oscilaciones compatibles con aperturas';
  return 'Sin cambios de riesgo en los proximos minutos';
}

const suave = (t: ReturnType<typeof useTema>, c: EstadoColor) =>
  c === 'ok' ? t.okSuave : c === 'precaucion' ? t.precaucionSuave : t.alertaSuave;

export function Pronostico({ perfil, lectura, historial }: Props) {
  const t = useTema();
  const insets = useSafeAreaInsets();
  const { termo, lotes, vvm, cargarLecturas } = useVacty();
  const cfg = configIA();
  const [remoto, setRemoto] = useState<{ temperatura: number; ts: number }[]>([]);
  const cargarRef = useRef(cargarLecturas);

  useEffect(() => {
    cargarRef.current = cargarLecturas;
  }, [cargarLecturas]);

  // El historial local solo se llena con la app abierta. Para pronosticar al abrir,
  // se completan los ultimos 15 minutos con las lecturas que ya guardo el servidor.
  useEffect(() => {
    let vivo = true;
    const traer = () => {
      cargarRef
        .current(new Date(Date.now() - 15 * 60_000))
        .then((ls) => {
          if (!vivo) return;
          setRemoto(
            ls
              .filter((l) => typeof l.temperatura === 'number')
              .map((l) => ({ temperatura: l.temperatura as number, ts: new Date(l.receivedAt).getTime() })),
          );
        })
        .catch(() => {});
    };
    traer();
    const id = setInterval(traer, 60_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [termo?.contenedor]);

  const puntos = useMemo(() => {
    const m = new Map<number, { temperatura: number; ts: number }>();
    for (const x of remoto) m.set(x.ts, x);
    for (const x of historial) m.set(x.ts, x);
    return [...m.values()].sort((a, b) => a.ts - b.ts);
  }, [remoto, historial]);

  // La ventana de 15 min se desliza sola: si el sensor deja de enviar, el pronóstico
  // se degrada a "sin datos" en vez de quedarse congelado con un número viejo.
  const [ahora, setAhora] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const p = useMemo(() => pronosticar(puntos, perfil, ahora || undefined), [puntos, perfil, ahora]);
  const [visible, setVisible] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<ExplicacionIA | null>(null);
  // Huella del pronóstico con el que se generó la explicación actual.
  const [base, setBase] = useState('');
  // Se consulta una sola vez a la vez: pulsar de nuevo solo reabre el resultado.
  const enCurso = useRef(false);
  const visibleRef = useRef(false);

  const color: EstadoColor | 'sub' = p.patron === 'sin-datos' ? 'sub' : META[p.nivel].color;
  const colorHex = t[color];
  const meta = p.patron === 'sin-datos' ? { texto: 'Sin datos', icono: 'time-outline' as IconName } : META[p.nivel];
  // La explicación se generó con otro nivel, otro patrón u otra estimación.
  const desactualizada = !!data && base !== '' && base !== huella(p);

  const abrirHoja = () => {
    visibleRef.current = true;
    setVisible(true);
  };

  const cerrar = () => {
    visibleRef.current = false;
    setVisible(false);
  };

  const consultar = async () => {
    if (!cfg || enCurso.current) return;
    enCurso.current = true;
    setCargando(true);
    setError('');
    try {
      const nombres = [...new Set(lotes.map((l) => l.vaccine.name))];
      const r = await explicarPronostico({
        termo: termo ? `Termo ${termo.contenedor}` : 'Termo',
        vacunas: nombres.length ? nombres : ['Sin lotes registrados'],
        min: perfil.min,
        max: perfil.max,
        temperatura: lectura?.temperatura ?? p.temperatura,
        pronostico: p,
        lotes: lotes
          .filter((l) => estadoDe(l) !== 'vencido')
          .slice(0, 6)
          .map((l) => ({ vacuna: l.vaccine.name, lote: l.lotNumber, vence: l.expiryDate, vvm: vvm[l.id] })),
      });
      setData(r);
      setBase(huella(p));
      // Si el usuario cerró la hoja para seguir usando la app, se le avisa al terminar.
      if (!visibleRef.current) avisar('Explicación lista. Toca para verla.', abrirHoja);
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'No se pudo consultar la IA.';
      setError(texto);
      if (!visibleRef.current) avisar(`No se pudo consultar la IA: ${texto}`);
    } finally {
      enCurso.current = false;
      setCargando(false);
    }
  };

  const abrir = () => {
    // Sin pronóstico no hay nada que explicar: no gastamos una llamada a la IA.
    if (!cfg || p.patron === 'sin-datos') return;
    abrirHoja();
    if (!data && !enCurso.current) void consultar();
  };

  return (
    <>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <View style={{ width: 4, borderRadius: 2, backgroundColor: colorHex }} />
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <T v="etiqueta" c="sub">VacTy Predict</T>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: p.patron === 'sin-datos' ? t.superficieAlt : suave(t, META[p.nivel].color),
              }}
            >
              <Ionicons name={meta.icono} size={12} color={colorHex} />
              <Text style={{ fontFamily: F.bold, fontSize: 11, color: colorHex }}>{meta.texto}</Text>
            </View>
          </View>

          <T v="subtitulo" style={{ color: colorHex }}>
            {titular(p)}
          </T>

          <T v="chico" c="sub">
            {p.patron === 'sin-datos'
              ? p.factores[0]
              : `${PATRON[p.patron]} · confianza ${Math.round(p.confianza * 100)}% · ${p.puntos} lecturas`}
          </T>

          {p.factores.slice(0, 2).map((f) => (
            <T key={f} v="chico" c="sub">
              • {f}
            </T>
          ))}

          {p.patron !== 'sin-datos' && (
            <T v="cuerpo" c="sub" style={{ marginTop: 2 }}>
              {p.recomendacion}
            </T>
          )}

          <View style={{ height: 4 }} />
          {p.patron === 'sin-datos' ? (
            <T v="chico" c="sub">
              La explicación con IA necesita lecturas del sensor. En cuanto lleguen, estará disponible.
            </T>
          ) : cfg ? (
            <Boton
              titulo={
                cargando
                  ? 'Generando explicación…'
                  : data
                    ? desactualizada
                      ? 'Ver explicación (desactualizada)'
                      : 'Ver explicación'
                    : 'Explicar con IA'
              }
              icono="sparkles"
              variante="texto"
              onPress={abrir}
            />
          ) : (
            <T v="chico" c="sub">
              IA opcional: configura una clave en .env para explicar este pronóstico.
            </T>
          )}
        </View>
      </View>

      <Modal visible={visible} transparent animationType="slide" onRequestClose={cerrar}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={cerrar} />
          <View
            style={{
              backgroundColor: t.bg,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingHorizontal: 24,
              paddingTop: 14,
              paddingBottom: insets.bottom + 20,
              maxHeight: '88%',
            }}
          >
            <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: t.borde, alignSelf: 'center', marginBottom: 14 }} />
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="sparkles" size={20} color={t.esOscuro ? t.primario : '#C9A400'} />
                <T v="titulo" style={{ flex: 1 }}>
                  Explicacion de VacTy
                </T>
                <Pressable onPress={cerrar} hitSlop={12}>
                  <Ionicons name="close" size={24} color={t.sub} />
                </Pressable>
              </View>
              {cfg && <T v="chico" c="sub">{etiquetaIA(cfg)}</T>}
              <Divisor />

              {cargando && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 18 }}>
                  <ActivityIndicator color={t.primario} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <T v="cuerpo" c="sub">Generando la explicación…</T>
                    <T v="chico" c="sub">Puedes cerrar esta hoja: te avisamos cuando esté lista.</T>
                  </View>
                </View>
              )}

              {!!error && (
                <View style={{ gap: 8 }}>
                  <T v="cuerpo" c="alerta">{error}</T>
                  <T v="chico" c="sub">El pronóstico local sigue disponible aunque la IA falle.</T>
                  {!cargando && (
                    <Boton titulo="Reintentar" icono="refresh" variante="texto" onPress={consultar} />
                  )}
                </View>
              )}

              {data && (
                <>
                  {desactualizada && !cargando && (
                    <View style={{ flexDirection: 'row', gap: 10, backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
                      <Ionicons name="alert-circle" size={18} color={t.precaucion} />
                      <T v="chico" c="precaucion" style={{ flex: 1 }}>
                        El pronóstico cambió desde esta explicación. Actualízala para que coincida con los datos actuales.
                      </T>
                    </View>
                  )}

                  <T v="cuerpo">{data.resumen}</T>

                  {data.pasos.length > 0 && (
                    <View style={{ gap: 8 }}>
                      <T v="etiqueta" c="sub">Pasos</T>
                      {data.pasos.map((paso, i) => (
                        <View key={`${i}-${paso}`} style={{ flexDirection: 'row', gap: 10 }}>
                          <Text style={{ fontFamily: F.bold, fontSize: 14, color: t.esOscuro ? t.primario : '#C9A400' }}>{i + 1}</Text>
                          <T v="cuerpo" style={{ flex: 1 }}>{paso}</T>
                        </View>
                      ))}
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name={data.requiereSupervisor ? 'people' : 'checkmark-circle'} size={18} color={data.requiereSupervisor ? t.precaucion : t.ok} />
                    <T v="chico" c={data.requiereSupervisor ? 'precaucion' : 'ok'} style={{ flex: 1 }}>
                      {data.requiereSupervisor
                        ? 'Requiere validacion del responsable de cadena de frio.'
                        : 'No requiere escalar segun el protocolo.'}
                    </T>
                  </View>

                  <T v="chico" c="sub">Fuente: {data.fuente}</T>

                  <View style={{ backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
                    <T v="chico" c="sub">{data.aviso}</T>
                  </View>

                  {!cargando && (
                    <Boton
                      titulo={desactualizada ? 'Actualizar explicación' : 'Generar otra explicación'}
                      icono="refresh"
                      variante={desactualizada ? 'primario' : 'texto'}
                      onPress={consultar}
                    />
                  )}
                  <Boton titulo="Cerrar" variante="texto" onPress={cerrar} />
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
