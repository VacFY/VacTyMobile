import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { Modulo } from '../lib/inteligencia';
import { F, useTema } from '../lib/theme';
import { T } from './ui';

/** Número del paso (1 antes, 2 durante, 3 después) en un círculo amarillo. */
export function PasoModulo({ paso, tam = 24 }: { paso: number; tam?: number }) {
  const t = useTema();
  return (
    <View style={{ width: tam, height: tam, borderRadius: tam / 2, backgroundColor: t.primario, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: F.xbold, fontSize: tam / 2, color: t.sobrePrimario }}>{paso}</Text>
    </View>
  );
}

/**
 * Encabezado de un módulo de VacTy Intelligence: el paso y el momento, el nombre del módulo y la pregunta que
 * responde. Una línea gruesa arriba lo separa del módulo anterior.
 */
export function ModuloCabecera({ m, accion }: { m: Modulo; accion?: ReactNode }) {
  const t = useTema();
  return (
    <View style={{ gap: 4, marginTop: 10, paddingTop: 16, borderTopWidth: 3, borderTopColor: t.texto }} accessibilityRole="header">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <PasoModulo paso={m.paso} />
        <T v="etiqueta" c="sub">{m.momento}</T>
        <View style={{ flex: 1 }} />
        {accion}
      </View>
      <T v="titulo">{m.nombre}</T>
      <T v="cuerpo" c="sub">{m.pregunta}</T>
    </View>
  );
}
