import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ModuloCabecera } from '../../components/Modulo';
import { Aparecer, Fila, Pantalla, Segmentos, T, Vacio } from '../../components/ui';
import { enviarCola } from '../../lib/cola';
import { mensajeError, useVacty } from '../../lib/estado';
import { hace } from '../../lib/formato';
import {
  listarIncidentes,
  listarJornadas,
  MODULOS,
  obtenerPrediccion,
  TEXTO_CAUSA,
  TEXTO_ESTADO,
  titularPronostico,
  type IncidenteResumen,
  type Jornada,
  type NivelRiesgo,
  type Prediccion,
} from '../../lib/inteligencia';
import { MODO_LOCAL } from '../../lib/local';
import { F, useTema, type EstadoColor } from '../../lib/theme';

type Filtro = 'abiertos' | 'revision' | 'todos';

const NIVEL: Record<NivelRiesgo, { texto: string; color: EstadoColor }> = {
  BAJO: { texto: 'Riesgo bajo', color: 'ok' },
  MEDIO: { texto: 'Riesgo medio', color: 'precaucion' },
  ALTO: { texto: 'Riesgo alto', color: 'alerta' },
};

/** VacTy Predict en una línea: el detalle y la explicación están en el Monitor, junto a la temperatura. */
function ResumenPredict({ p, fallo }: { p: Prediccion | null; fallo: boolean }) {
  const irAlMonitor = () => router.navigate('/');
  if (MODO_LOCAL || fallo) {
    return (
      <Fila
        icono="water"
        titulo="Míralo en el Monitor"
        detalle={MODO_LOCAL ? 'En modo local se calcula en el celular.' : 'Sin respuesta del servidor: el Monitor lo calcula en el celular.'}
        onPress={irAlMonitor}
        ultimo
      />
    );
  }
  if (!p) return <T v="chico" c="sub">Calculando el pronóstico…</T>;
  const nivel = NIVEL[p.level];
  return (
    <Fila
      icono={p.estimable && p.level !== 'BAJO' ? 'warning' : 'shield-checkmark'}
      color={p.estimable ? nivel.color : undefined}
      titulo={titularPronostico(p.estimable, p.outOfRange, p.minutesToLimit, p.pattern)}
      detalle={`${p.estimable ? nivel.texto : 'Sin datos suficientes'} · toca para ver el detalle y la explicación`}
      onPress={irAlMonitor}
      ultimo
    />
  );
}

function FilaIncidente({ i, ultimo }: { i: IncidenteResumen; ultimo: boolean }) {
  const t = useTema();
  const abierto = i.status === 'ABIERTO' || i.status === 'EN_INVESTIGACION';
  const color = abierto ? t.alerta : i.status === 'EN_REVISION' ? t.precaucion : t.ok;
  return (
    <Pressable onPress={() => router.push(`/incidente/${i.id}`)} accessibilityRole="button" accessibilityLabel={`Incidente ${i.id}, ${TEXTO_ESTADO[i.status]}`}>
      <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 16, borderBottomWidth: ultimo ? 0 : StyleSheet.hairlineWidth, borderBottomColor: t.borde }}>
        <View style={{ width: 4, borderRadius: 2, backgroundColor: color }} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontFamily: F.bold, fontSize: 16, color: t.texto, flex: 1 }}>
              #{i.id} · {TEXTO_CAUSA[i.cause]} · termo {i.contenedor}
            </Text>
            <T v="chico" c="sub">{TEXTO_ESTADO[i.status]}</T>
          </View>
          <T v="chico" c="sub">
            {i.maxTemp != null ? `Máx ${i.maxTemp.toFixed(1)} °C · ` : ''}
            {i.minutesOutOfRange != null ? `${i.minutesOutOfRange} min fuera · ` : ''}
            {i.exposedLots != null ? `${i.exposedLots} lote(s) expuesto(s)` : ''}
          </T>
          <T v="chico" c="sub">{hace(i.startedAt)}</T>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * VacTy Intelligence: sus tres módulos en el orden en que acompañan a la vacunación.
 * 1 Antes · VacTy Predict, 2 Durante · VacTy Incident y 3 Después · VacTy Report.
 */
export default function Intelligence() {
  const { url, termo } = useVacty();
  const contenedor = termo?.contenedor ?? null;
  const [filtro, setFiltro] = useState<Filtro>('abiertos');
  const [incidentes, setIncidentes] = useState<IncidenteResumen[]>([]);
  const [prediccion, setPrediccion] = useState<Prediccion | null>(null);
  const [falloPredict, setFalloPredict] = useState(false);
  const [jornada, setJornada] = useState<Jornada | null | undefined>(undefined);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    if (MODO_LOCAL) return;
    setCargando(true);
    setError('');
    const [p, js, lista] = await Promise.allSettled([
      contenedor ? obtenerPrediccion(url, contenedor) : Promise.reject(new Error('sin termo')),
      contenedor ? listarJornadas(url, contenedor) : Promise.resolve([] as Jornada[]),
      enviarCola(url).then(() => listarIncidentes(url)), // lo que quedó pendiente sin señal, y luego la lista
    ]);
    if (p.status === 'fulfilled') {
      setPrediccion(p.value);
      setFalloPredict(false);
    } else {
      setFalloPredict(true);
    }
    setJornada(js.status === 'fulfilled' ? (js.value.find((j) => j.status === 'ABIERTA') ?? null) : undefined);
    if (lista.status === 'fulfilled') setIncidentes(lista.value);
    else setError(mensajeError(lista.reason));
    setCargando(false);
  }, [url, contenedor]);

  useFocusEffect(
    useCallback(() => {
      void cargar();
    }, [cargar]),
  );

  const porInvestigar = incidentes.filter((i) => i.status === 'ABIERTO' || i.status === 'EN_INVESTIGACION').length;
  const visibles = incidentes.filter((i) =>
    filtro === 'abiertos' ? i.status === 'ABIERTO' || i.status === 'EN_INVESTIGACION' : filtro === 'revision' ? i.status === 'EN_REVISION' : true,
  );

  return (
    <Pantalla
      titulo="VacTy Intelligence"
      subtitulo="Te acompaña antes, durante y después de vacunar. El sistema calcula; la IA solo explica, pregunta y redacta."
      onRefresh={cargar}
      refrescando={cargando}
    >
      {/* 1 · Antes */}
      <Aparecer i={1} style={{ gap: 6 }}>
        <ModuloCabecera m={MODULOS.predict} />
        <ResumenPredict p={prediccion} fallo={falloPredict} />
      </Aparecer>

      {/* 2 · Durante */}
      <Aparecer i={2}>
        <ModuloCabecera
          m={MODULOS.incident}
          accion={porInvestigar > 0 ? <T v="etiqueta" c="alerta">{porInvestigar} por investigar</T> : undefined}
        />
      </Aparecer>
      {MODO_LOCAL ? (
        <Vacio icono="cloud-offline" titulo="No disponible en modo local" texto="Los incidentes se investigan con el servidor." />
      ) : (
        <>
          <Aparecer i={3}>
            <Segmentos
              opciones={[
                { clave: 'abiertos', titulo: 'Por investigar' },
                { clave: 'revision', titulo: 'En revisión' },
                { clave: 'todos', titulo: 'Todos' },
              ]}
              valor={filtro}
              onChange={setFiltro}
            />
          </Aparecer>
          {!!error && <T v="cuerpo" c="alerta">{error}</T>}
          {!error && !cargando && visibles.length === 0 ? (
            <T v="chico" c="sub">
              {filtro === 'abiertos'
                ? 'Nada por investigar. Cuando un termo sale de rango, toca "Investigar con VacTy Incident" en su alerta del Monitor.'
                : 'No hay incidentes con este filtro.'}
            </T>
          ) : (
            <Aparecer i={4}>
              <View>
                {visibles.map((i, n) => (
                  <FilaIncidente key={i.id} i={i} ultimo={n === visibles.length - 1} />
                ))}
              </View>
            </Aparecer>
          )}
        </>
      )}

      {/* 3 · Después */}
      <Aparecer i={5} style={{ gap: 6 }}>
        <ModuloCabecera m={MODULOS.report} />
        {MODO_LOCAL ? (
          <T v="chico" c="sub">Las jornadas y sus informes necesitan el servidor.</T>
        ) : (
          <>
            <Fila
              icono="calendar"
              color={jornada ? 'ok' : undefined}
              titulo={jornada ? `Jornada abierta · ${jornada.establecimiento}` : 'Abrir jornada de vacunación'}
              detalle={jornada ? 'Registra las dosis y ciérrala: así sale el informe' : 'Al cerrarla, VacTy Report arma el informe del día'}
              onPress={() => router.push('/jornada')}
              ultimo
            />
            <T v="chico" c="sub">Los informes se corrigen y se aprueban en el panel web.</T>
          </>
        )}
      </Aparecer>
    </Pantalla>
  );
}
