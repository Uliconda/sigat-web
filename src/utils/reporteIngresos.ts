import type { Equipo } from "../types";
import { descargarExcel } from "./excel";
import { formatearFechaCorta, ingresosEnRango } from "./fechaIngreso";
import { cargarPdf, encabezado, fechaArchivo, MARGEN, NARANJA, numerarPaginas, tituloApartado } from "./pdf";
import { describirUbicacion } from "./ubicacion";

const describirPeriodo = (desde: string, hasta: string) =>
  desde && hasta
    ? `del ${formatearFechaCorta(desde)} al ${formatearFechaCorta(hasta)}`
    : desde
      ? `desde el ${formatearFechaCorta(desde)}`
      : hasta
        ? `hasta el ${formatearFechaCorta(hasta)}`
        : "todas las fechas";

const nombreArchivo = (ext: string) => `Equipos_ingresados_${fechaArchivo()}.${ext}`;

const categoriaDe = (e: Equipo) => [e.categoria, e.subcategoria].filter(Boolean).join(" › ") || "---";

export async function descargarIngresosPdf(equipos: Equipo[], desde: string, hasta: string) {
  const { total, sinFecha, meses } = ingresosEnRango(equipos, desde, hasta);
  if (total === 0) return { total, sinFecha };

  const { doc, autoTable, finDeTabla } = await cargarPdf("landscape");
  let y = encabezado(
    doc,
    "Equipos ingresados - SIGAT",
    describirPeriodo(desde, hasta),
    `${total} equipo${total === 1 ? "" : "s"}${sinFecha ? ` · ${sinFecha} sin fecha de ingreso (no incluidos)` : ""}`,
    "Periodo"
  );

  autoTable(doc, {
    startY: y,
    head: [["Mes", "Equipos ingresados"]],
    body: meses.map((m) => [m.mes, String(m.equipos.length)]),
    foot: [["Total", String(total)]],
    theme: "grid",
    headStyles: { fillColor: NARANJA, textColor: "#fff" },
    footStyles: { fillColor: "#eeeeee", textColor: "#000", fontStyle: "bold" },
    styles: { fontSize: 9 },
    tableWidth: 120,
    margin: { left: MARGEN, right: MARGEN },
  });
  y = finDeTabla() + 12;

  for (const { mes, equipos: lista } of meses) {
    y = tituloApartado(doc, `${mes} (${lista.length})`, y, { tamano: 12 });
    autoTable(doc, {
      startY: y + 3,
      head: [["Ingreso", "ID", "Nombre / Modelo", "Marca", "No. Serie", "Categoría", "Ubicación", "Registró"]],
      body: lista.map((e) =>
        [
          formatearFechaCorta(e.ingreso),
          e.id,
          e.nombre || "Sin nombre",
          e.marca || "---",
          e.no_serie || "---",
          categoriaDe(e),
          describirUbicacion(e) || "Sin edificio",
          String(e.personal_registro || "---"),
        ].map(String)
      ),
      theme: "grid",
      headStyles: { fillColor: NARANJA, textColor: "#fff" },
      styles: { fontSize: 7.5, overflow: "linebreak" },
      columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 22 } },
      margin: { left: MARGEN, right: MARGEN },
    });
    y = finDeTabla() + 10;
  }

  numerarPaginas(doc);
  doc.save(nombreArchivo("pdf"));
  return { total, sinFecha };
}

export async function descargarIngresosExcel(equipos: Equipo[], desde: string, hasta: string) {
  const { total, sinFecha, meses } = ingresosEnRango(equipos, desde, hasta);
  if (total === 0) return { total, sinFecha };
  await descargarExcel(nombreArchivo("xlsx"), [
    {
      nombre: "Ingresos",
      filas: meses.flatMap(({ mes, equipos: lista }) =>
        lista.map((e) => ({
          "Fecha de ingreso": formatearFechaCorta(e.ingreso),
          Mes: mes,
          ID: e.id,
          "Nombre / Modelo": e.nombre || "Sin nombre",
          Marca: e.marca || "",
          "No. Serie": e.no_serie || "",
          Categoría: categoriaDe(e),
          Ubicación: describirUbicacion(e) || "Sin edificio",
          Estado: e.estado || "",
          Registró: String(e.personal_registro || ""),
        }))
      ),
    },
    { nombre: "Resumen por mes", filas: meses.map((m) => ({ Mes: m.mes, "Equipos ingresados": m.equipos.length })) },
  ]);
  return { total, sinFecha };
}
