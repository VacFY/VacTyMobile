import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { avisar } from '../lib/aviso';
import { mensajeError, useVacty } from '../lib/estado';
import { explicarPrediccion, obtenerPrediccion, TEXTO_ORIGEN, type Explicacion, type NivelRiesgo, type Prediccion, type Procedimiento } from '../lib/inteligencia';
import { MODO_LOCAL } from '../lib/local';
import { pronosticar, type Pronostico as PronosticoLocal } from '../lib/predecir';
import { F, useTema, type EstadoColor } from '../lib/theme';
import type { PerfilVacuna } from '../lib/vacunas';
import { Boton, Divisor, T, type IconName } from './ui';

type Props = {
  perfil: PerfilVacuna;
  lectura: { temperatura: number; ts: number } | null;
  historial: { temperatura: number; ts: number }[];
};

/** Lo que muestra la tarjeta, venga del servidor o (sin servidor) del cálculo en el celular. */
type Vista = {
  origen: 'servidor' | 'celular';
  nivel: NivelRiesgo;
  estimable: boolean;
  titular: string;
  detalle: string;
  factores: string[];
  recomendacion: string | null;
  procedimiento: Procedimiento | null;
};

const REFRESCO_MS = 20_000;

const META: Record<NivelRiesgo, { texto: string; color: EstadoColor; icono: IconName }> = {
  BAJO: { texto: 'Riesgo bajo', color: 'ok', icono: 'shield-checkmark' },
  MEDIO: { texto: 'Riesgo medio', color: 'precaucion', icono: 'warning' },
  ALTO: { texto: 'Riesgo alto', color: 'alerta', icono: 'alert-circle' },
};

const PATRON: Record<string, string> = {
  CALENTAMIENTO: 'La temperatura sube',
  ENFRIAMIENTO: 'La temperatura baja',
  OSCILACION: 'Oscilaciones como de aperturas',
  ESTABLE: 'Temperatura estable',
  SIN_DATOS: 'Sin datos suficientes',
};

function titular(estimable: boolean, fuera: boolean, minutos: number | null, patron: string): string {
  if (!estimable) return 'Recolectando lecturas para pronosticar';
  if (fuera) return 'La temperatura ya está fuera de rango';
  if (minutos !== null && minutos <= 30) return `Posible salida de rango en ~${Math.max(1, Math.round(minutos))} min`;
  if (patron === 'CALENTAMIENTO') return 'Calentamiento progresivo';
  if (patron === 'ENFRIAMIENTO') return 'Enfriamiento progresivo';
  if (patron === 'OSCILACION') return 'Oscilaciones compatibles con aperturas';
  return 'Sin cambios de riesgo en los próximos minutos';
}

function desdeServidor(p: Prediccion): Vista {
  return {
    origen: 'servidor',
    nivel: p.level,
    estimable: p.estimable,
    titular: titular(p.estimable, p.outOfRange, p.minutesToLimit, p.pattern),
    detalle: p.estimable ? `${PATRON[p.pattern]} · confianza ${Math.round(p.confidence * 100)}% · ${p.quality.points} lecturas` : (p.factors[0] ?? ''),
    factores: p.estimable ? p.factors.slice(0, 2) : [],
    recomendacion: null,
    procedimiento: p.procedure,
  };
}

function desdeCelular(p: PronosticoLocal): Vista {
  const estimable = p.patron !== 'sin-datos';
  const patron = p.patron === 'sin-datos' ? 'SIN_DATOS' : p.patron.toUpperCase();
  return {
    origen: 'celular',
    nivel: p.nivel.toUpperCase() as NivelRiesgo,
    estimable,
    titular: titular(estimable, !!p.causa && p.minutosAlLimite === 0, p.minutosAlLimite, patron),
    detalle: estimable ? `${PATRON[patron]} · confianza ${Math.round(p.confianza * 100)}% · ${p.puntos} lecturas` : (p.factores[0] ?? ''),
    factores: estimable ? p.factores.slice(0, 2) : [],
    recomendacion: estimable ? p.recomendacion : null,
    procedimiento: null,
  };
}

const suave = (t: ReturnType<typeof useTema>, c: EstadoColor) => (c === 'ok' ? t.okSuave : c === 'precaucion' ? t.precaucionSuave : t.alertaSuave);

/**
 * VacTy Predict. El pronóstico lo calcula el backend con cada lectura (sin IA) y se refresca cada 20 s. Si el
 * servidor no responde, se usa el mismo algoritmo en el celular con las lecturas que ya tiene. La IA solo explica
 * el pronóstico cuando se pide, y la llamada la hace el servidor (la app no tiene ninguna clave).
 */
export function Pronostico({ perfil, historial }: Props) {
  const t = useTema();
  const insets = useSafeAreaInsets();
  const { termo, url, cargarLecturas } = useVacty();
  const contenedor = termo?.contenedor ?? null;
  const [servidor, setServidor] = useState<Prediccion | null>(null);
  const [remoto, setRemoto] = useState<{ temperatura: number; ts: number }[]>([]);
  const cargarRef = useRef(cargarLecturas);

  useEffect(() => {
    cargarRef.current = cargarLecturas;
  }, [cargarLecturas]);

  // Pronóstico del servidor.
  useEffect(() => {
    if (!contenedor || MODO_LOCAL) return;
    let vivo = true;
    const traer = () => {
      obtenerPrediccion(url, contenedor)
        .then((p) => {
          if (vivo) setServidor(p);
        })
        .catch(() => {
          if (vivo) setServidor(null);
        });
    };
    traer();
    const id = setInterval(traer, REFRESCO_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [contenedor, url]);

  // Respaldo sin servidor: los últimos 15 minutos que ya guardó el servidor más lo recibido en vivo.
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
  }, [contenedor]);

  const puntos = useMemo(() => {
    const m = new Map<number, { temperatura: number; ts: number }>();
    for (const x of remoto) m.set(x.ts, x);
    for (const x of historial) m.set(x.ts, x);
    return [...m.values()].sort((a, b) => a.ts - b.ts);
  }, [remoto, historial]);

  // La ventana de 15 min se desliza sola: si el sensor deja de enviar, el respaldo pasa a "sin datos".
  const [ahora, setAhora] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const local = useMemo(() => pronosticar(puntos, perfil, ahora || undefined), [puntos, perfil, ahora]);
  // Al cambiar de termo no se muestra el pronóstico del anterior mientras llega el nuevo.
  const vigente = servidor && servidor.contenedor === contenedor ? servidor : null;
  const v = vigente ? desdeServidor(vigente) : desdeCelular(local);

  const [visible, setVisible] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<Explicacion | null>(null);
  const enCurso = useRef(false);
  const visibleRef = useRef(false);

  const color: EstadoColor | 'sub' = v.estimable ? META[v.nivel].color : 'sub';
  const colorHex = t[color];
  const meta = v.estimable ? META[v.nivel] : { texto: 'Sin datos', icono: 'time-outline' as IconName };
  // La explicación se generó con otro nivel de riesgo.
  const desactualizada = !!data && data.level !== v.nivel;
  const puedeExplicar = v.origen === 'servidor' && v.estimable;

  const abrirHoja = useCallback(() => {
    visibleRef.current = true;
    setVisible(true);
  }, []);

  const cerrar = () => {
    visibleRef.current = false;
    setVisible(false);
  };

  const consultar = async () => {
    if (!contenedor || enCurso.current) return;
    enCurso.current = true;
    setCargando(true);
    setError('');
    try {
      const r = await explicarPrediccion(url, contenedor);
      setData(r);
      // Si se cerró la hoja para seguir usando la app, se avisa al terminar.
      if (!visibleRef.current) avisar('Explicación lista. Toca para verla.', abrirHoja);
    } catch (e) {
      const texto = mensajeError(e);
      setError(texto);
      if (!visibleRef.current) avisar(`No se pudo explicar el pronóstico: ${texto}`);
    } finally {
      enCurso.current = false;
      setCargando(false);
    }
  };

  const abrir = () => {
    if (!puedeExplicar) return;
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
                backgroundColor: v.estimable ? suave(t, META[v.nivel].color) : t.superficieAlt,
              }}
            >
              <Ionicons name={meta.icono} size={12} color={colorHex} />
              <Text style={{ fontFamily: F.bold, fontSize: 11, color: colorHex }}>{meta.texto}</Text>
            </View>
          </View>

          <T v="subtitulo" style={{ color: colorHex }}>{v.titular}</T>
          {!!v.detalle && <T v="chico" c="sub">{v.detalle}</T>}
          {v.factores.map((f) => (
            <T key={f} v="chico" c="sub">• {f}</T>
          ))}

          {v.procedimiento && (
            <T v="cuerpo" c="sub" style={{ marginTop: 2 }}>
              {v.procedimiento.text}
              {!v.procedimiento.approved && <Text style={{ fontFamily: F.semi }}> (sugerencia en borrador, aún no aprobada)</Text>}
            </T>
          )}
          {!!v.recomendacion && <T v="cuerpo" c="sub" style={{ marginTop: 2 }}>{v.recomendacion}</T>}
          {v.origen === 'celular' && v.estimable && <T v="chico" c="sub">Calculado en el celular: el servidor no respondió.</T>}

          <View style={{ height: 4 }} />
          {!v.estimable ? (
            <T v="chico" c="sub">La explicación necesita lecturas del sensor. En cuanto lleguen, estará disponible.</T>
          ) : puedeExplicar ? (
            <Boton
              titulo={cargando ? 'Generando explicación…' : data ? (desactualizada ? 'Ver explicación (desactualizada)' : 'Ver explicación') : 'Explicar el pronóstico'}
              icono="sparkles"
              variante="texto"
              onPress={abrir}
            />
          ) : (
            <T v="chico" c="sub">La explicación necesita conexión con el servidor.</T>
          )}
        </View>
      </View>

      <Modal visible={visible} transparent animationType="slide" onRequestClose={cerrar}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={cerrar} accessibilityLabel="Cerrar" />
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
                <T v="titulo" style={{ flex: 1 }}>Por qué este riesgo</T>
                <Pressable onPress={cerrar} hitSlop={12} accessibilityLabel="Cerrar">
                  <Ionicons name="close" size={24} color={t.sub} />
                </Pressable>
              </View>
              {data && (
                <T v="chico" c="sub">
                  {TEXTO_ORIGEN[data.generatedBy]}
                  {data.model ? ` · ${data.model}` : ''}
                </T>
              )}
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
                  <T v="chico" c="sub">El pronóstico sigue disponible aunque la explicación falle.</T>
                  {!cargando && <Boton titulo="Reintentar" icono="refresh" variante="texto" onPress={consultar} />}
                </View>
              )}

              {data && (
                <>
                  {desactualizada && !cargando && (
                    <View style={{ flexDirection: 'row', gap: 10, backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
                      <Ionicons name="alert-circle" size={18} color={t.precaucion} />
                      <T v="chico" c="texto" style={{ flex: 1 }}>
                        El pronóstico cambió desde esta explicación. Actualízala para que coincida con los datos actuales.
                      </T>
                    </View>
                  )}
                  {!!data.aiMessage && <T v="chico" c="sub">Sin IA: {data.aiMessage}</T>}

                  <T v="cuerpo">{data.summary}</T>

                  {data.steps.length > 0 && (
                    <View style={{ gap: 8 }}>
                      <T v="etiqueta" c="sub">Qué hacer</T>
                      {data.steps.map((paso, i) => (
                        <View key={`${i}-${paso}`} style={{ flexDirection: 'row', gap: 10 }}>
                          <Text style={{ fontFamily: F.bold, fontSize: 14, color: t.esOscuro ? t.primario : '#8A6E00' }}>{i + 1}</Text>
                          <T v="cuerpo" style={{ flex: 1 }}>{paso}</T>
                        </View>
                      ))}
                    </View>
                  )}

                  {data.requiresSupervisor && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="people" size={18} color={t.alerta} />
                      <T v="chico" c="alerta" style={{ flex: 1 }}>Avisa al responsable de cadena de frío.</T>
                    </View>
                  )}

                  {data.procedure && (
                    <T v="chico" c="sub">
                      Procedimiento {data.procedure.code} v{data.procedure.version}
                      {data.procedure.approved ? ' (aprobado)' : ' (borrador: aún no aprobado por el personal de salud)'}
                    </T>
                  )}

                  <View style={{ backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
                    <T v="chico" c="sub">{data.disclaimer}</T>
                  </View>

                  {!cargando && (
                    <Boton
                      titulo={desactualizada ? 'Actualizar explicación' : 'Explicar de nuevo'}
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
