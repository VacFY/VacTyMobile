import { Pressable, StyleSheet, Text, View } from 'react-native';
import { esInvestigable, type AlertaServidor } from '../lib/api';
import { hace } from '../lib/formato';
import { F, useTema } from '../lib/theme';
import { Punto, T } from './ui';

const TITULO: Record<AlertaServidor['type'], string> = {
  OUT_OF_RANGE: 'Fuera de rango',
  RAPID_CHANGE: 'Cambio brusco',
  SENSOR_OFFLINE: 'Sensor sin datos',
  INVALID_READING: 'Lectura inválida',
  LOT_EXPIRING: 'Lote por vencer',
  LOT_EXPIRED: 'Lote vencido',
  RISK_FORECAST: 'Aviso preventivo',
};
const ESTADO = { ACTIVE: 'Sin atender', ACKNOWLEDGED: 'Vista', RESOLVED: 'Resuelta' } as const;

// Una alerta como linea de una cronologia: franja de color, texto y hora. Sin recuadro.
export function AlertaFila({ a, onReconocer, onInvestigar, ultimo }: { a: AlertaServidor; onReconocer?: (id: number) => void; onInvestigar?: (a: AlertaServidor) => void; ultimo?: boolean }) {
  const t = useTema();
  const resuelta = a.status === 'RESOLVED';
  const nivel = a.severity === 'CRITICAL' ? 'alerta' : 'precaucion';
  const preventiva = a.type === 'RISK_FORECAST';
  const color = resuelta ? t.sub : t[nivel];
  return (
    <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 16, borderBottomWidth: ultimo ? 0 : StyleSheet.hairlineWidth, borderBottomColor: t.borde, opacity: resuelta ? 0.7 : 1 }}>
      <View style={{ width: 4, borderRadius: 2, backgroundColor: color }} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {a.status === 'ACTIVE' && <Punto color={color} pulso />}
          <Text style={{ fontFamily: F.bold, fontSize: 16, color, flex: 1 }}>
            {preventiva && !resuelta ? 'VacTy Predict · ' : a.severity === 'CRITICAL' && !resuelta ? 'Crítica · ' : ''}
            {a.title || TITULO[a.type] || 'Alerta'}
          </Text>
          <T v="chico" c="sub">{ESTADO[a.status]}</T>
        </View>
        <T v="cuerpo" c="sub">{a.message}</T>
        {!!a.affectedLots?.length && (
          <T v="chico" c="sub">Lotes: {a.affectedLots.map((l) => `${l.vaccine} ${l.lotNumber}`).join(', ')}</T>
        )}
        <T v="chico" c="sub">{hace(a.startedAt)}</T>
        <View style={{ flexDirection: 'row', gap: 22, flexWrap: 'wrap' }}>
          {a.status === 'ACTIVE' && onReconocer && (
            <Pressable onPress={() => onReconocer(a.id)} hitSlop={10} style={{ alignSelf: 'flex-start', marginTop: 6, borderBottomWidth: 2, borderBottomColor: t.primario }}>
              <Text style={{ fontFamily: F.bold, fontSize: 14, color: t.texto }}>Marcar como vista</Text>
            </Pressable>
          )}
          {onInvestigar && esInvestigable(a) && (
            <Pressable onPress={() => onInvestigar(a)} hitSlop={10} style={{ alignSelf: 'flex-start', marginTop: 6, borderBottomWidth: 2, borderBottomColor: t.borde }}>
              <Text style={{ fontFamily: F.bold, fontSize: 14, color: t.texto }}>Investigar con VacTy Incident</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
