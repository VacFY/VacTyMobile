import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Aparecer, Pantalla, Seccion, T, Vacio } from '../../components/ui';
import { mensajeError, useVacty } from '../../lib/estado';
import { obtenerInforme, TEXTO_ORIGEN, type Informe } from '../../lib/inteligencia';
import { MODO_LOCAL } from '../../lib/local';
import { useTema } from '../../lib/theme';

const CIFRAS: { clave: string; nombre: string }[] = [
  { clave: 'dosis.total', nombre: 'Dosis' },
  { clave: 'temp.pct_en_rango', nombre: '% en rango' },
  { clave: 'temp.max', nombre: 'Máx °C' },
  { clave: 'alertas.total', nombre: 'Alertas' },
];

/** Informe de la jornada. Se corrige y se aprueba en el panel web; aquí se consulta. */
export default function InformePantalla() {
  const t = useTema();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { url } = useVacty();
  const [informe, setInforme] = useState<Informe | null>(null);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    if (MODO_LOCAL) return;
    try {
      setInforme(await obtenerInforme(url, Number(id)));
      setError('');
    } catch (e) {
      setError(mensajeError(e));
    }
  }, [url, id]);

  useEffect(() => {
    if (MODO_LOCAL) return;
    let vivo = true;
    obtenerInforme(url, Number(id))
      .then((r) => {
        if (vivo) setInforme(r);
      })
      .catch((e) => {
        if (vivo) setError(mensajeError(e));
      });
    return () => {
      vivo = false;
    };
  }, [url, id]);

  if (MODO_LOCAL) {
    return (
      <Pantalla titulo="Informe" atras>
        <Vacio icono="cloud-offline" titulo="No disponible en modo local" />
      </Pantalla>
    );
  }
  if (!informe) {
    return (
      <Pantalla titulo="Informe" atras>
        <T v="cuerpo" c={error ? 'alerta' : 'sub'}>{error || 'Cargando el informe…'}</T>
      </Pantalla>
    );
  }

  const m = informe.metrics;
  return (
    <Pantalla
      titulo={`Informe · termo ${informe.report.contenedor}`}
      subtitulo={`VacTy Report · ${m['periodo.desde'] ?? ''} – ${m['periodo.hasta'] ?? ''} · ${informe.report.status === 'APROBADO' ? 'Aprobado' : 'Borrador'} · v${informe.version.version}`}
      atras
      onRefresh={cargar}
    >
      <Aparecer i={1}>
        <View style={{ flexDirection: 'row', gap: 22, flexWrap: 'wrap' }}>
          {CIFRAS.map((c) => (
            <View key={c.clave}>
              <T v="etiqueta" c="sub">{c.nombre}</T>
              <T v="titulo">{m[c.clave] ?? '—'}</T>
            </View>
          ))}
        </View>
      </Aparecer>
      <T v="chico" c="sub">
        Cifras calculadas por el sistema · {TEXTO_ORIGEN[informe.version.generatedBy] ?? informe.version.generatedBy}
        {informe.version.aiMessage ? ` · ${informe.version.aiMessage}` : ''}
      </T>

      {informe.sections.map((s, i) => (
        <Aparecer key={s.key} i={2 + i}>
          <Seccion titulo={s.title}>
            <T v="cuerpo">{s.renderedText}</T>
          </Seccion>
        </Aparecer>
      ))}

      {informe.pending.length > 0 && (
        <Seccion titulo="Pendientes">
          {informe.pending.map((p) => (
            <T key={p} v="chico" c="sub">• {p}</T>
          ))}
        </Seccion>
      )}

      <View style={{ backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
        <T v="chico" c="sub">{informe.disclaimer} Para corregirlo o aprobarlo, usa el panel web.</T>
      </View>
    </Pantalla>
  );
}
