import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Aparecer, Pantalla, Segmentos, T, Vacio } from '../../components/ui';
import { mensajeError, useVacty } from '../../lib/estado';
import { hace } from '../../lib/formato';
import { listarIncidentes, TEXTO_CAUSA, TEXTO_ESTADO, type IncidenteResumen } from '../../lib/inteligencia';
import { MODO_LOCAL } from '../../lib/local';
import { F, useTema } from '../../lib/theme';
import { enviarCola } from '../../lib/cola';

type Filtro = 'abiertos' | 'revision' | 'todos';

function Fila({ i, ultimo }: { i: IncidenteResumen; ultimo: boolean }) {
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

export default function Incidentes() {
  const { url } = useVacty();
  const [filtro, setFiltro] = useState<Filtro>('abiertos');
  const [lista, setLista] = useState<IncidenteResumen[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    if (MODO_LOCAL) return;
    setCargando(true);
    setError('');
    try {
      await enviarCola(url); // lo que quedó pendiente sin señal
      setLista(await listarIncidentes(url));
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }, [url]);

  useFocusEffect(
    useCallback(() => {
      void cargar();
    }, [cargar]),
  );

  const visibles = lista.filter((i) =>
    filtro === 'abiertos' ? i.status === 'ABIERTO' || i.status === 'EN_INVESTIGACION' : filtro === 'revision' ? i.status === 'EN_REVISION' : true,
  );

  return (
    <Pantalla titulo="Incidentes" subtitulo="Cada salida de rango abre un expediente. Responde lo que sepas: el supervisor lo revisa." onRefresh={cargar} refrescando={cargando}>
      {MODO_LOCAL ? (
        <Vacio icono="cloud-offline" titulo="No disponible en modo local" texto="Los incidentes se investigan con el servidor." />
      ) : (
        <>
          <Aparecer i={1}>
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
            <Vacio icono="checkmark-circle" titulo="Nada por aquí" texto={filtro === 'abiertos' ? 'No hay incidentes por investigar.' : 'No hay incidentes con este filtro.'} />
          ) : (
            <Aparecer i={2}>
              <View>
                {visibles.map((i, n) => (
                  <Fila key={i.id} i={i} ultimo={n === visibles.length - 1} />
                ))}
              </View>
            </Aparecer>
          )}
        </>
      )}
    </Pantalla>
  );
}
