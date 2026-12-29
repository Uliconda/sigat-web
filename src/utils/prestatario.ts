export type TipoPrestatario = "alumno" | "docente";

/** Mismo dominio que usa la función `notificaciones-prestamos` por defecto. */
export const DOMINIO_CORREO = "cesba-queretaro.edu.mx";

const PARTICULAS = new Set(["de", "del", "la", "las", "los"]);

const palabrasDe = (texto: string): string[] =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .map((palabra) => palabra.replace(/[^a-z0-9-]/g, ""))
    .filter(Boolean);

/** Usuario de correo de un docente: d.(primer nombre).(primer apellido). "De la Cruz" cuenta como un apellido. */
export function usuarioDocente(nombres: string, apellidos: string): string {
  const nombre = palabrasDe(nombres)[0];
  const palabras = palabrasDe(apellidos);
  const fin = palabras.findIndex((palabra) => !PARTICULAS.has(palabra));
  if (!nombre || fin === -1) return "";
  return `d.${nombre}.${palabras.slice(0, fin + 1).join("")}`;
}

/** El identificador se guarda en `alumno_matricula`; con él se arma el correo de los avisos. */
export const esUsuarioDocente = (identificador?: string | null): boolean =>
  /^d\.[a-z0-9-]+\.[a-z0-9-]+$/.test(identificador ?? "");

export function errorIdentificador(tipo: TipoPrestatario, identificador: string): string | null {
  if (tipo === "alumno") {
    return /^\d+$/.test(identificador) ? null : "Escribe la matrícula del alumno, solo con números.";
  }
  return esUsuarioDocente(identificador) ? null : "El usuario del docente debe tener la forma d.nombre.apellido, sin acentos ni espacios.";
}

export const correoDe = (identificador: string): string => `${identificador}@${DOMINIO_CORREO}`;
