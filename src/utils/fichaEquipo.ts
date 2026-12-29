import { ESTADOS, esEstado, estaFuera } from "../constants/estados.ts";
import type { Asignacion, Equipo, MovimientoEquipo, Personal } from "../types";
import { poseedorDe } from "./movimientos.ts";
import { describirUbicacion, esPrestamoVencido, fechaDe } from "./ubicacion.ts";

/** Clase de color de la etiqueta de estado (la misma en la tabla y en la ficha). */
export function claseEstado(estado?: string): string {
  if (esEstado(estado, ESTADOS.DISPONIBLE)) return "disponible";
  if (esEstado(estado, ESTADOS.PRESTADO, ESTADOS.SIN_ENTREGAR)) return "prestado";
  if (esEstado(estado, ESTADOS.NO_RESPONDE)) return "falta";
  return "otro";
}

const texto = (valor: unknown): string | null => {
  if (typeof valor !== "string" && typeof valor !== "number") return null;
  const limpio = String(valor).trim();
  return limpio || null;
};

/** Quita el "(matrícula)" o "(departamento)" final de poseedor_actual para quedarse con el nombre. */
const soloNombre = (poseedor: string | null) => poseedor?.replace(/\s*\([^)]*\)\s*$/, "").trim() || null;

export interface Tenencia {
  /** prestamo: alumno o docente · asignacion: personal administrativo · ninguna: nadie lo tiene. */
  tipo: "prestamo" | "asignacion" | "ninguna";
  quien: string | null;
  /** Matrícula, usuario de correo o departamento. */
  detalle: string | null;
  etiquetaDetalle: "Matrícula" | "Usuario" | "Departamento" | null;
  desde: Date | null;
  /** Administrador que lo prestó o asignó. */
  registradoPor: string | null;
  /** historial: dato exacto del movimiento · ultimo-cambio: solo se sabe quién modificó el equipo por última vez. */
  fuenteRegistro: "historial" | "ultimo-cambio" | null;
  vencido: boolean;
  responsiva: Date | null;
}

interface Fuentes {
  personal?: Personal[];
  asignaciones?: Asignacion[];
  /** Movimientos del equipo, del más reciente al más antiguo. null mientras cargan o si no se pudieron leer. */
  movimientos?: MovimientoEquipo[] | null;
}

const NADIE: Tenencia = {
  tipo: "ninguna",
  quien: null,
  detalle: null,
  etiquetaDetalle: null,
  desde: null,
  registradoPor: null,
  fuenteRegistro: null,
  vencido: false,
  responsiva: null,
};

/** Quién tiene ahora el equipo, desde cuándo y qué administrador se lo dio. */
export function tenenciaActual(equipo: Equipo, { personal = [], asignaciones = [], movimientos = null }: Fuentes = {}): Tenencia {
  if (!estaFuera(equipo.estado)) return NADIE;

  const ultimoPrestamo = movimientos?.find((m) => m.tipo === "prestamo") ?? null;
  const registro = (): Pick<Tenencia, "registradoPor" | "fuenteRegistro"> => {
    const delHistorial = texto(ultimoPrestamo?.realizado_por_nombre);
    if (delHistorial) return { registradoPor: delHistorial, fuenteRegistro: "historial" };
    const ultimo = texto(equipo.usuarioActual);
    return ultimo ? { registradoPor: ultimo, fuenteRegistro: "ultimo-cambio" } : { registradoPor: null, fuenteRegistro: null };
  };

  if (equipo.personal_id) {
    const persona = personal.find((p) => p.id === equipo.personal_id);
    const asignacion = asignaciones.find((a) => a.equipo_id === equipo.id && !a.fecha_fin);
    const porAsignacion = texto(asignacion?.asignado_por);
    return {
      ...NADIE,
      tipo: "asignacion",
      quien: texto(persona?.nombre) ?? texto(equipo.alumno_nombre) ?? soloNombre(texto(equipo.poseedor_actual)),
      detalle: texto(persona?.departamento),
      etiquetaDetalle: texto(persona?.departamento) ? "Departamento" : null,
      desde: fechaDe(asignacion?.fecha_inicio) ?? fechaDe(equipo.fecha_prestamo),
      ...(porAsignacion ? { registradoPor: porAsignacion, fuenteRegistro: "historial" as const } : registro()),
    };
  }

  const identificador = texto(equipo.alumno_matricula) ?? texto(equipo.matricula);
  return {
    ...NADIE,
    tipo: "prestamo",
    quien: texto(equipo.alumno_nombre) ?? soloNombre(texto(equipo.poseedor_actual)),
    detalle: identificador,
    etiquetaDetalle: identificador ? (/^\d+$/.test(identificador) ? "Matrícula" : "Usuario") : null,
    desde: fechaDe(equipo.fecha_prestamo),
    ...registro(),
    vencido: esPrestamoVencido(equipo),
    responsiva: fechaDe(equipo.responsiva_aceptada_en),
  };
}

export interface UltimaDevolucion {
  quien: string | null;
  recibio: string | null;
  fecha: Date | null;
}

/** La devolución más reciente, para saber quién lo tuvo antes de quedar disponible. */
export function ultimaDevolucion(movimientos: MovimientoEquipo[] | null | undefined): UltimaDevolucion | null {
  const m = movimientos?.find((mov) => mov.tipo === "devolucion");
  if (!m) return null;
  return { quien: poseedorDe(m.antes), recibio: texto(m.realizado_por_nombre), fecha: fechaDe(m.fecha_evento) };
}

/** Datos descriptivos del equipo; solo los que tienen valor. */
export function datosDelEquipo(equipo: Equipo, formatearFecha: (fecha: Date) => string): { etiqueta: string; valor: string }[] {
  const categoria = [equipo.categoria, equipo.subcategoria, equipo.subSubcategoria]
    .map(texto)
    .filter((parte) => parte && parte.toUpperCase() !== "GENERAL")
    .join(" › ");
  const revision = fechaDe(equipo.fecha_revision ?? equipo.lastCheck);
  const ingreso = texto(equipo.fecha_ingreso) ?? texto(equipo.fecha_registro);
  const fechaIngreso = ingreso ? fechaDe(ingreso.length === 10 ? `${ingreso}T12:00:00` : ingreso) : null;
  const filas: [string, string | null][] = [
    ["Categoría", categoria || null],
    ["Marca", texto(equipo.marca)],
    ["No. de serie", texto(equipo.no_serie)],
    ["Descripción", texto(equipo.descripcion)],
    ["Condición física", texto(equipo.condicion_fisica)],
    ["Ubicación", describirUbicacion(equipo) || null],
    ["Fecha de ingreso", fechaIngreso ? formatearFecha(fechaIngreso) : null],
    ["Dio de alta", texto(equipo.personal_registro)],
    ["Última revisión", revision ? formatearFecha(revision) : null],
    ["Nota de revisión", texto(equipo.observacion_revision)],
  ];
  return filas.filter((f): f is [string, string] => Boolean(f[1])).map(([etiqueta, valor]) => ({ etiqueta, valor }));
}

/** "hace 5 min", "hace 3 h", "hace 2 días". */
export function haceCuanto(fecha: Date, ahora: number = Date.now()): string {
  const minutos = Math.max(0, Math.floor((ahora - fecha.getTime()) / 60000));
  if (minutos < 1) return "hace un momento";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 48) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias} día${dias === 1 ? "" : "s"}`;
}
