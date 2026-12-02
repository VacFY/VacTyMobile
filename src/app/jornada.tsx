import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Aparecer, Boton, Campo, Pantalla, Seccion, T, Vacio } from '../components/ui';
import { mensajeError, useVacty } from '../lib/estado';
import { hace } from '../lib/formato';
import { abrirJornada, cerrarJornada, crearInformeJornada, listarJornadas, type Jornada } from '../lib/inteligencia';
import { MODO_LOCAL } from '../lib/local';
import { F, useTema } from '../lib/theme';

/** Contador de dosis con botones grandes (se usa con guantes y de pie). */
function Contador({ nombre, valor, onCambio }: { nombre: string; valor: number; onCambio: (v: number) => void }) {
  const t = useTema();
  const boton = (icono: 'remove' | 'add', delta: number, etiqueta: string) => (
    <Pressable
      onPress={() => onCambio(Math.max(0, Math.min(10000, valor + delta)))}
      accessibilityRole="button"
      accessibilityLabel={`${etiqueta} una dosis de ${nombre}`}
      hitSlop={6}
      style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.superficieAlt }}
    >
      <Ionicons name={icono} size={22} color={t.texto} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.borde }}>
      <T v="subtitulo" style={{ flex: 1 }}>{nombre}</T>
      {boton('remove', -1, 'Quitar')}
      <Text style={{ fontFamily: F.xbold, fontSize: 22, minWidth: 44, textAlign: 'center', color: t.texto }} accessibilityLabel={`${valor} dosis`}>
        {valor}
      </Text>
      {boton('add', 1, 'Sumar')}
    </View>
  );
}

export default function JornadaPantalla() {
  const t = useTema();
  const { url, termo, lotes, vacunas } = useVacty();
  const [jornadas, setJornadas] = useState<Jornada[]>([]);
  const [establecimiento, setEstablecimiento] = useState('');
  const [dosis, setDosis] = useState<Record<number, number>>({});
  const [observaciones, setObservaciones] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ color: 'ok' | 'alerta' | 'sub'; texto: string } | null>(null);

  const cargar = useCallback(async () => {
    if (MODO_LOCAL || !termo) return;
    try {
      setJornadas(await listarJornadas(url, termo.contenedor));
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    }
  }, [url, termo]);

  useFocusEffect(
    useCallback(() => {
      void cargar();
    }, [cargar]),
  );

  if (MODO_LOCAL || !termo) {
    return (
      <Pantalla titulo="Jornada" atras>
        <Vacio icono="cloud-offline" titulo="No disponible" texto={MODO_LOCAL ? 'Las jornadas se registran en el servidor.' : 'Primero vincula un termo.'} />
      </Pantalla>
    );
  }

  const abierta = jornadas.find((j) => j.status === 'ABIERTA') ?? null;
  const ultima = jornadas.find((j) => j.status === 'CERRADA') ?? null;
  // Las vacunas del termo primero; si no hay lotes, todo el catálogo.
  const enTermo = new Set(lotes.map((l) => l.vaccine.id));
  const lista = enTermo.size ? vacunas.filter((v) => enTermo.has(v.id)) : vacunas;
  const total = Object.values(dosis).reduce((s, n) => s + n, 0);

  const abrir = async () => {
    setOcupado('abrir');
    setAviso(null);
    try {
      await abrirJornada(url, termo.contenedor, establecimiento.trim());
      setAviso({ color: 'ok', texto: 'Jornada abierta. Ciérrala al terminar de vacunar.' });
      await cargar();
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  };

  const cerrar = async () => {
    if (!abierta) return;
    setOcupado('cerrar');
    setAviso(null);
    try {
      const filas = Object.entries(dosis)
        .filter(([, n]) => n > 0)
        .map(([vaccineId, n]) => ({ vaccineId: Number(vaccineId), doses: n }));
      const j = await cerrarJornada(url, abierta.id, filas, observaciones.trim());
      setDosis({});
      setObservaciones('');
      setAviso({ color: 'ok', texto: `Jornada cerrada con ${j.totalDoses} dosis.` });
      await cargar();
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  };

  const informe = async (j: Jornada) => {
    setOcupado('informe');
    setAviso({ color: 'sub', texto: 'Generando el informe: puede tardar unos segundos.' });
    try {
      const r = await crearInformeJornada(url, j.id);
      setAviso(null);
      router.push(`/informe/${r.report.id}`);
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <Pantalla titulo="Jornada" subtitulo={`VacTy Report · termo ${termo.contenedor}`} atras onRefresh={cargar}>
      {aviso && <T v="cuerpo" c={aviso.color}>{aviso.texto}</T>}

      {abierta ? (
        <>
          <Aparecer i={1}>
            <View style={{ gap: 4 }}>
              <T v="etiqueta" c="ok">Jornada abierta</T>
              <T v="titulo">{abierta.establecimiento}</T>
              <T v="chico" c="sub">Abierta {hace(abierta.startedAt)}</T>
            </View>
          </Aparecer>
          <Seccion titulo={`Dosis aplicadas · ${total}`}>
            <T v="chico" c="sub">Solo totales por vacuna: no se registran datos de pacientes.</T>
            {lista.map((v) => (
              <Contador key={v.id} nombre={v.name} valor={dosis[v.id] ?? 0} onCambio={(n) => setDosis((d) => ({ ...d, [v.id]: n }))} />
            ))}
          </Seccion>
          <Seccion titulo="Observaciones">
            <TextInput
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              maxLength={1000}
              placeholder="Opcional"
              placeholderTextColor={t.sub}
              accessibilityLabel="Observaciones"
              style={{ minHeight: 48, borderBottomWidth: 2, borderBottomColor: observaciones ? t.primario : t.borde, fontFamily: F.med, fontSize: 16, color: t.texto, paddingVertical: 8 }}
            />
          </Seccion>
          <Boton titulo={ocupado === 'cerrar' ? 'Cerrando…' : 'Cerrar jornada'} icono="checkmark-done" variante="oscuro" onPress={cerrar} deshabilitado={ocupado != null} />
        </>
      ) : (
        <Aparecer i={1}>
          <View style={{ gap: 16 }}>
            <T v="cuerpo" c="sub">Abre la jornada al empezar a vacunar con este termo. Al cerrarla sale su informe.</T>
            <Campo icono="business" etiqueta="Establecimiento de salud" value={establecimiento} onChangeText={setEstablecimiento} maxLength={150} />
            <Boton titulo={ocupado === 'abrir' ? 'Abriendo…' : 'Abrir jornada'} icono="play" onPress={abrir} deshabilitado={ocupado != null || !establecimiento.trim()} />
          </View>
        </Aparecer>
      )}

      {ultima && (
        <Seccion titulo="Última jornada cerrada">
          <T v="cuerpo">
            {ultima.establecimiento} · {ultima.totalDoses} dosis · {hace(ultima.endedAt ?? ultima.startedAt)}
          </T>
          <Boton titulo={ocupado === 'informe' ? 'Generando informe…' : 'Generar su informe'} icono="document-text" variante="texto" onPress={() => informe(ultima)} deshabilitado={ocupado != null} />
        </Seccion>
      )}
    </Pantalla>
  );
}
