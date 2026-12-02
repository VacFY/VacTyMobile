import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Aparecer, Boton, Chip, Divisor, Pantalla, Seccion, T, Vacio } from '../../components/ui';
import { encolar, enviarCola, esSinConexion } from '../../lib/cola';
import { mensajeError, useVacty } from '../../lib/estado';
import { hace } from '../../lib/formato';
import {
  analizarIncidente,
  enviarARevision,
  nuevoClientId,
  obtenerExpediente,
  registrarEvidencia,
  responderPreguntas,
  siguientesPreguntas,
  TEXTO_CAUSA,
  TEXTO_ESTADO,
  TEXTO_ORIGEN,
  type Expediente,
  type Pregunta,
  type Respuesta,
} from '../../lib/inteligencia';
import { MODO_LOCAL } from '../../lib/local';
import { cargar, guardar } from '../../lib/storage';
import { F, useTema } from '../../lib/theme';

const SI_NO = ['Sí', 'No', 'No sé'];

function Respuestas({ p, valor, onCambio }: { p: Pregunta; valor: string; onCambio: (v: string) => void }) {
  const t = useTema();
  return (
    <View style={{ gap: 10, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.borde }}>
      <T v="subtitulo">{p.text}</T>
      {!!p.reason && <T v="chico" c="sub">{p.reason}</T>}
      {p.answerType === 'TEXTO' ? (
        <TextInput
          value={valor}
          onChangeText={onCambio}
          multiline
          maxLength={500}
          placeholder="Escribe tu respuesta"
          placeholderTextColor={t.sub}
          accessibilityLabel={p.text}
          style={{ minHeight: 48, borderBottomWidth: 2, borderBottomColor: valor ? t.primario : t.borde, fontFamily: F.med, fontSize: 16, color: t.texto, paddingVertical: 8 }}
        />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(p.answerType === 'SI_NO' ? SI_NO : p.options).map((o) => (
            <Chip key={o} texto={o} activo={valor === o} onPress={() => onCambio(o)} />
          ))}
        </View>
      )}
    </View>
  );
}

export default function Incidente() {
  const t = useTema();
  const { id: idTexto } = useLocalSearchParams<{ id: string }>();
  const id = Number(idTexto);
  const { url } = useVacty();
  const clave = `vacty.expediente.${id}`;
  const [exp, setExp] = useState<Expediente | null>(null);
  const [desdeCache, setDesdeCache] = useState(false);
  const [respuestas, setRespuestas] = useState<Record<number, string>>({});
  const [accion, setAccion] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ color: 'ok' | 'alerta' | 'sub'; texto: string } | null>(null);
  const [origenPreguntas, setOrigenPreguntas] = useState<string | null>(null);
  // Un clientId por pregunta: reenviar sin señal no duplica la respuesta.
  const ids = useRef<Record<number, string>>({});

  const mostrar = useCallback(
    (e: Expediente) => {
      setExp(e);
      setDesdeCache(false);
      guardar(clave, e);
    },
    [clave],
  );

  const recargar = useCallback(async () => {
    if (MODO_LOCAL || !id) return;
    try {
      const enviados = await enviarCola(url);
      if (enviados > 0) setAviso({ color: 'ok', texto: 'Se enviaron las respuestas guardadas sin señal.' });
      mostrar(await obtenerExpediente(url, id));
    } catch (e) {
      const guardado = await cargar<Expediente | null>(clave, null);
      if (guardado && esSinConexion(e)) {
        setExp(guardado);
        setDesdeCache(true);
      } else {
        setAviso({ color: 'alerta', texto: mensajeError(e) });
      }
    }
  }, [url, id, clave, mostrar]);

  useFocusEffect(
    useCallback(() => {
      void recargar();
    }, [recargar]),
  );

  const ejecutar = async (nombre: string, fn: () => Promise<Expediente>, exito?: string) => {
    setOcupado(nombre);
    setAviso(null);
    try {
      mostrar(await fn());
      if (exito) setAviso({ color: 'ok', texto: exito });
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  };

  const pedirPreguntas = async () => {
    setOcupado('preguntas');
    setAviso(null);
    try {
      const turno = await siguientesPreguntas(url, id);
      setOrigenPreguntas(
        turno.finished
          ? turno.finishedReason === 'LIMITE_PREGUNTAS'
            ? 'Se llegó al máximo de preguntas.'
            : 'No hay más datos útiles que preguntar.'
          : turno.generatedBy && turno.generatedBy !== 'EXISTENTES'
            ? TEXTO_ORIGEN[turno.generatedBy]
            : null,
      );
      mostrar(await obtenerExpediente(url, id));
    } catch (e) {
      setAviso({ color: 'alerta', texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  };

  const responder = async () => {
    if (!exp) return;
    const lista: Respuesta[] = exp.questions
      .filter((q) => q.status === 'PENDIENTE' && respuestas[q.id]?.trim())
      .map((q) => {
        ids.current[q.id] ??= nuevoClientId();
        return { questionId: q.id, answer: respuestas[q.id].trim(), clientId: ids.current[q.id], observedAt: new Date().toISOString() };
      });
    if (lista.length === 0) {
      setAviso({ color: 'sub', texto: 'Responde al menos una pregunta.' });
      return;
    }
    setOcupado('responder');
    setAviso(null);
    try {
      mostrar(await responderPreguntas(url, id, lista));
      setRespuestas({});
      setAviso({ color: 'ok', texto: 'Respuestas guardadas en el expediente.' });
    } catch (e) {
      if (esSinConexion(e)) {
        await encolar({ tipo: 'respuestas', incidentId: id, answers: lista });
        setAviso({ color: 'sub', texto: 'Sin señal: tus respuestas quedaron guardadas y se enviarán al volver la conexión.' });
      } else {
        setAviso({ color: 'alerta', texto: mensajeError(e) });
      }
    } finally {
      setOcupado(null);
    }
  };

  const registrar = async () => {
    const texto = accion.trim();
    if (texto.length < 3) return;
    const clientId = nuevoClientId();
    const observedAt = new Date().toISOString();
    setOcupado('accion');
    setAviso(null);
    try {
      mostrar(await registrarEvidencia(url, id, 'ACCION', texto, clientId, observedAt));
      setAccion('');
      setAviso({ color: 'ok', texto: 'Acción registrada.' });
    } catch (e) {
      if (esSinConexion(e)) {
        await encolar({ tipo: 'evidencia', incidentId: id, kind: 'ACCION', description: texto, clientId, observedAt });
        setAccion('');
        setAviso({ color: 'sub', texto: 'Sin señal: la acción quedó guardada y se enviará al volver la conexión.' });
      } else {
        setAviso({ color: 'alerta', texto: mensajeError(e) });
      }
    } finally {
      setOcupado(null);
    }
  };

  if (MODO_LOCAL) {
    return (
      <Pantalla titulo="Incidente" atras>
        <Vacio icono="cloud-offline" titulo="No disponible en modo local" texto="Los incidentes se investigan con el servidor." />
      </Pantalla>
    );
  }
  if (!exp) {
    return (
      <Pantalla titulo="Incidente" atras>
        {aviso ? <T v="cuerpo" c={aviso.color}>{aviso.texto}</T> : <T v="cuerpo" c="sub">Cargando el expediente…</T>}
      </Pantalla>
    );
  }

  const inc = exp.incident;
  const f = exp.facts;
  const bloqueado = inc.status === 'EN_REVISION' || inc.status === 'REVISADO';
  const pendientes = exp.questions.filter((q) => q.status === 'PENDIENTE');
  const respondidas = exp.questions.filter((q) => q.status === 'RESPONDIDA');
  const a = exp.analysis;

  return (
    <Pantalla
      titulo={`Incidente #${inc.id}`}
      subtitulo={`VacTy Incident · ${TEXTO_CAUSA[inc.cause]} · termo ${inc.contenedor} · ${TEXTO_ESTADO[inc.status]} · ${hace(inc.startedAt)}`}
      atras
      onRefresh={recargar}
    >
      {desdeCache && <T v="chico" c="sub">Sin conexión: estás viendo la última versión guardada en el celular.</T>}
      {aviso && <T v="cuerpo" c={aviso.color}>{aviso.texto}</T>}

      {f && (
        <Aparecer i={1}>
          <View style={{ flexDirection: 'row', gap: 22, flexWrap: 'wrap' }}>
            <View>
              <T v="etiqueta" c="sub">Máxima</T>
              <T v="titulo">{f.max != null ? `${f.max.toFixed(1)} °C` : '—'}</T>
            </View>
            <View>
              <T v="etiqueta" c="sub">Fuera de rango</T>
              <T v="titulo">{`${f.minutesOutOfRange} min`}</T>
            </View>
            <View>
              <T v="etiqueta" c="sub">Lotes expuestos</T>
              <T v="titulo">{f.lots.length}</T>
            </View>
            <View>
              <T v="etiqueta" c="sub">Vacíos</T>
              <T v="titulo" c={f.gaps.length ? 'alerta' : 'texto'}>{f.gaps.length}</T>
            </View>
          </View>
        </Aparecer>
      )}

      {f && f.lots.length > 0 && (
        <Seccion titulo="Lotes potencialmente expuestos">
          {f.lots.map((l) => (
            <T key={l.lotId} v="cuerpo">
              {l.vaccine} · lote {l.lotNumber}
              {l.lotRangeExceeded ? ' · rango superado' : ''}
              {l.sensitiveToCause ? (inc.cause === 'FRIO' ? ' · sensible a congelación' : ' · sensible al calor') : ''}
            </T>
          ))}
          <T v="chico" c="sub">Requieren evaluación según protocolo.</T>
        </Seccion>
      )}

      <Seccion titulo={`Preguntas · ${exp.questions.length} de ${exp.maxQuestions}`}>
        {!!origenPreguntas && <T v="chico" c="sub">{origenPreguntas}</T>}
        {pendientes.map((q) => (
          <Respuestas key={q.id} p={q} valor={respuestas[q.id] ?? ''} onCambio={(v) => setRespuestas((r) => ({ ...r, [q.id]: v }))} />
        ))}
        {pendientes.length > 0 ? (
          <View style={{ marginTop: 10 }}>
            <Boton titulo={ocupado === 'responder' ? 'Guardando…' : 'Guardar respuestas'} icono="checkmark" onPress={responder} deshabilitado={ocupado != null || bloqueado} />
          </View>
        ) : (
          !bloqueado && (
            <Boton titulo={ocupado === 'preguntas' ? 'Buscando qué preguntar…' : 'Pedir preguntas'} icono="help-circle" variante="texto" onPress={pedirPreguntas} deshabilitado={ocupado != null} />
          )
        )}
        {respondidas.map((q) => (
          <View key={q.id} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10 }}>
            <T v="chico" c="sub" style={{ flex: 1 }}>{q.text}</T>
            <T v="subtitulo">{exp.evidence.find((e) => e.code === q.evidenceCode)?.value ?? '—'}</T>
          </View>
        ))}
      </Seccion>

      {!bloqueado && (
        <Seccion titulo="Registrar una acción">
          <TextInput
            value={accion}
            onChangeText={setAccion}
            multiline
            maxLength={1000}
            placeholder="Ej.: cambié los paquetes fríos y moví el termo a la sombra"
            placeholderTextColor={t.sub}
            accessibilityLabel="Acción realizada"
            style={{ minHeight: 48, borderBottomWidth: 2, borderBottomColor: accion ? t.primario : t.borde, fontFamily: F.med, fontSize: 16, color: t.texto, paddingVertical: 8 }}
          />
          <Boton titulo={ocupado === 'accion' ? 'Guardando…' : 'Registrar'} icono="add" variante="texto" onPress={registrar} deshabilitado={ocupado != null || accion.trim().length < 3} />
        </Seccion>
      )}

      <Seccion titulo="Análisis preliminar">
        {!a ? (
          <T v="cuerpo" c="sub">Aún no hay análisis. Responde las preguntas y pídelo.</T>
        ) : (
          <View style={{ gap: 10 }}>
            <T v="chico" c="sub">
              {TEXTO_ORIGEN[a.generatedBy]} · {hace(a.createdAt)}
              {a.aiMessage ? ` · Sin IA: ${a.aiMessage}` : ''}
            </T>
            {a.hypotheses.length === 0 ? (
              <T v="cuerpo" c="sub">Sin hipótesis.</T>
            ) : (
              a.hypotheses.map((h) => (
                <View key={h.statement} style={{ gap: 4, paddingVertical: 8 }}>
                  <T v="etiqueta" c="precaucion">{`No confirmada · confianza ${h.confidence.toLowerCase()}`}</T>
                  <T v="cuerpo">{h.statement}</T>
                  <T v="chico" c="sub">Evidencias: {h.supportingEvidence.join(', ')}</T>
                </View>
              ))
            )}
            {a.unknowns.length > 0 && (
              <>
                <Divisor />
                <T v="etiqueta" c="sub">Lo que falta saber</T>
                {a.unknowns.slice(0, 6).map((u) => (
                  <T key={u} v="chico" c="sub">• {u}</T>
                ))}
              </>
            )}
          </View>
        )}
        {!bloqueado && (
          <Boton titulo={ocupado === 'analisis' ? 'Analizando…' : a ? 'Volver a analizar' : 'Analizar el expediente'} icono="sparkles" variante="texto" onPress={() => ejecutar('analisis', () => analizarIncidente(url, id))} deshabilitado={ocupado != null} />
        )}
      </Seccion>

      <View style={{ backgroundColor: t.superficieAlt, borderRadius: 14, padding: 14 }}>
        <T v="chico" c="sub">{exp.disclaimer}</T>
      </View>

      {!bloqueado ? (
        <Boton titulo={ocupado === 'enviar' ? 'Enviando…' : 'Enviar a revisión'} icono="send" variante="oscuro" onPress={() => ejecutar('enviar', () => enviarARevision(url, id), 'Expediente enviado al supervisor.')} deshabilitado={ocupado != null} />
      ) : (
        <T v="cuerpo" c="sub">
          {inc.status === 'REVISADO' ? `Revisado por el supervisor${exp.review.notes ? `: ${exp.review.notes}` : '.'}` : 'Enviado a revisión: espera al supervisor.'}
        </T>
      )}
    </Pantalla>
  );
}
