import type { Equipo, EquipoData } from "../types";

const dos = (n: number) => String(n).padStart(2, "0");

export const hoyISO = (fecha = new Date()) => `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;

export function fechaIngresoDe(equipo: Pick<EquipoData, "fecha_ingreso" | "fecha_registro">): string | null {
  if (equipo.fecha_ingreso) return equipo.fecha_ingreso.slice(0, 10);
  if (!equipo.fecha_registro) return null;
  const registro = new Date(equipo.fecha_registro);
  return Number.isNaN(registro.getTime()) ? null : hoyISO(registro);
}

export function formatearFechaCorta(iso: string | null | undefined): string {
  if (!iso) return "";
  const [anio, mes, dia] = iso.slice(0, 10).split("-");
  return anio && mes && dia ? `${dia}/${mes}/${anio}` : iso;
}

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

export const nombreMes = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export interface IngresosPorMes {
  mes: string;
  equipos: (Equipo & { ingreso: string })[];
}

export function ingresosEnRango(equipos: Equipo[], desde = "", hasta = "") {
  const conFecha: (Equipo & { ingreso: string })[] = [];
  let sinFecha = 0;
  for (const equipo of equipos) {
    const ingreso = fechaIngresoDe(equipo);
    if (!ingreso) {
      sinFecha++;
      continue;
    }
    if ((desde && ingreso < desde) || (hasta && ingreso > hasta)) continue;
    conFecha.push({ ...equipo, ingreso });
  }
  conFecha.sort(
    (a, b) => a.ingreso.localeCompare(b.ingreso) || a.id.localeCompare(b.id, "es", { numeric: true, sensitivity: "base" })
  );

  const meses: IngresosPorMes[] = [];
  for (const equipo of conFecha) {
    const mes = nombreMes(equipo.ingreso);
    const ultimo = meses[meses.length - 1];
    if (ultimo?.mes === mes) ultimo.equipos.push(equipo);
    else meses.push({ mes, equipos: [equipo] });
  }
  return { total: conFecha.length, sinFecha, meses };
}
