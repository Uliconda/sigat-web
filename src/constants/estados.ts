export const ESTADOS = Object.freeze({
  DISPONIBLE: "Disponible",
  PRESTADO: "Prestado",
  SIN_ENTREGAR: "Sin entregar",
  NO_RESPONDE: "No responde",
  FUERA_DE_SERVICIO: "Fuera de Servicio",
} as const);

export type Estado = (typeof ESTADOS)[keyof typeof ESTADOS];

const normalizar = (estado: unknown): string => String(estado ?? "").trim().toUpperCase();

export function esEstado(estado: string | null | undefined, ...valores: Estado[]): boolean {
  const actual = normalizar(estado);
  return valores.some((valor) => normalizar(valor) === actual);
}

export const estaFuera = (estado: string | null | undefined): boolean =>
  esEstado(estado, ESTADOS.PRESTADO, ESTADOS.SIN_ENTREGAR, ESTADOS.NO_RESPONDE);
