import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { escucharAvisos, type Aviso as Datos } from '../lib/aviso';
import { F, useTema } from '../lib/theme';

const DURACION_MS = 5000;

export function Aviso() {
  const t = useTema();
  const insets = useSafeAreaInsets();
  const [actual, setActual] = useState<Datos | null>(null);

  useEffect(() => escucharAvisos(setActual), []);

  useEffect(() => {
    if (!actual) return;
    const id = setTimeout(() => setActual(null), DURACION_MS);
    return () => clearTimeout(id);
  }, [actual]);

  if (!actual) return null;

  const abrir = () => {
    const accion = actual.alTocar;
    setActual(null);
    accion?.();
  };

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 88 }}>
      <Pressable
        onPress={abrir}
        accessibilityRole="button"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: t.texto,
          borderRadius: 16,
          paddingHorizontal: 16,
          paddingVertical: 14,
          shadowColor: '#000',
          shadowOpacity: 0.25,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
        }}
      >
        <Ionicons name="checkmark-circle" size={20} color={t.bg} />
        <Text style={{ flex: 1, fontFamily: F.med, fontSize: 13, color: t.bg }}>{actual.texto}</Text>
        {actual.alTocar && <Ionicons name="chevron-forward" size={18} color={t.bg} />}
      </Pressable>
    </View>
  );
}
