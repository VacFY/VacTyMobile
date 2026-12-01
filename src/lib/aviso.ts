/**
 * Avisos flotantes para tareas que terminan cuando el usuario ya cerró la pantalla
 * (por ejemplo, la explicación con IA). No usa notificaciones del sistema: se dibuja
 * encima de la app, así que funciona en Expo Go y en el APK.
 */
export type Aviso = { texto: string; alTocar?: () => void };
type Oyente = (a: Aviso) => void;

const oyentes = new Set<Oyente>();

export function avisar(texto: string, alTocar?: () => void) {
  oyentes.forEach((f) => f({ texto, alTocar }));
}

export function escucharAvisos(f: Oyente) {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}
