import assert from "node:assert/strict";
import { test } from "node:test";
import { claseEstado, datosDelEquipo, haceCuanto, tenenciaActual, ultimaDevolucion } from "./fichaEquipo.ts";

const mov = (datos) => ({ id: "m", equipo_id: "EQ-1", equipo_nombre: null, antes: null, despues: null, detalle: null,
  realizado_por_nombre: null, fecha_evento: "2026-12-10T10:00:00Z", fecha_registro: "2026-12-10T10:00:00Z", origen: "sistema", ...datos });

test("un equipo disponible no lo tiene nadie", () => {
  assert.equal(tenenciaActual({ id: "EQ-1", estado: "Disponible", usuarioActual: "Ana" }).tipo, "ninguna");
  assert.equal(tenenciaActual({ id: "EQ-1", estado: "Fuera de Servicio" }).tipo, "ninguna");
});

test("préstamo a alumno: nombre, matrícula y quién lo prestó según el historial", () => {
  const equipo = { id: "EQ-1", estado: "Prestado", alumno_nombre: "Juan Pérez", alumno_matricula: "2314209",
    poseedor_actual: "Juan Pérez (2314209)", fecha_prestamo: "2026-12-10T10:00:00Z", usuarioActual: "Otro admin",
    responsiva_aceptada_en: "2026-12-10T10:00:00Z" };
  const t = tenenciaActual(equipo, { movimientos: [mov({ tipo: "estado", realizado_por_nombre: "X" }), mov({ tipo: "prestamo", realizado_por_nombre: "Laura Admin" })] });
  assert.equal(t.tipo, "prestamo");
  assert.equal(t.quien, "Juan Pérez");
  assert.equal(t.detalle, "2314209");
  assert.equal(t.etiquetaDetalle, "Matrícula");
  assert.equal(t.registradoPor, "Laura Admin");
  assert.equal(t.fuenteRegistro, "historial");
  assert.ok(t.responsiva instanceof Date);
  assert.equal(t.vencido, true);
});

test("docente: el identificador es su usuario de correo", () => {
  const t = tenenciaActual({ id: "EQ-1", estado: "Prestado", alumno_nombre: "Rosa Díaz", alumno_matricula: "d.rosa.diaz" });
  assert.equal(t.etiquetaDetalle, "Usuario");
});

test("sin historial, usa el último usuario que modificó el equipo y lo marca como aproximado", () => {
  const t = tenenciaActual({ id: "EQ-1", estado: "Prestado", poseedor_actual: "Juan (123)", usuarioActual: "Uli" }, { movimientos: null });
  assert.equal(t.quien, "Juan");
  assert.equal(t.registradoPor, "Uli");
  assert.equal(t.fuenteRegistro, "ultimo-cambio");
});

test("asignación a personal administrativo: persona, departamento y quién lo asignó", () => {
  const equipo = { id: "EQ-1", estado: "Prestado", personal_id: "p1", alumno_nombre: "María", categoria: "ADMINISTRATIVOS",
    fecha_prestamo: "2026-01-01T10:00:00Z" };
  const t = tenenciaActual(equipo, {
    personal: [{ id: "p1", nombre: "María López", departamento: "Contabilidad" }],
    asignaciones: [
      { equipo_id: "EQ-1", fecha_inicio: "2025-01-01T00:00:00Z", fecha_fin: "2025-06-01T00:00:00Z", asignado_por: "Viejo" },
      { equipo_id: "EQ-1", fecha_inicio: "2026-02-01T00:00:00Z", fecha_fin: null, asignado_por: "Pedro Admin" },
    ],
  });
  assert.equal(t.tipo, "asignacion");
  assert.equal(t.quien, "María López");
  assert.equal(t.detalle, "Contabilidad");
  assert.equal(t.registradoPor, "Pedro Admin");
  assert.equal(t.desde?.toISOString(), "2026-02-01T00:00:00.000Z");
  assert.equal(t.vencido, false);
});

test("última devolución: quién lo tenía y quién lo recibió", () => {
  const d = ultimaDevolucion([mov({ tipo: "devolucion", antes: { alumno_nombre: "Juan", alumno_matricula: "1" }, realizado_por_nombre: "Ana" })]);
  assert.deepEqual({ quien: d.quien, recibio: d.recibio }, { quien: "Juan (1)", recibio: "Ana" });
  assert.equal(ultimaDevolucion([]), null);
});

test("datos del equipo: omite los vacíos y la subcategoría GENERAL", () => {
  const filas = datosDelEquipo({ id: "EQ-1", categoria: "CÓMPUTO", subcategoria: "GENERAL", marca: "Dell", no_serie: " ", edificio: "A" }, () => "f");
  assert.deepEqual(filas.map((f) => f.etiqueta), ["Categoría", "Marca", "Ubicación"]);
  assert.equal(filas[0].valor, "CÓMPUTO");
});

test("haceCuanto y claseEstado", () => {
  const ahora = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(haceCuanto(new Date(ahora - 5 * 60000), ahora), "hace 5 min");
  assert.equal(haceCuanto(new Date(ahora - 3 * 3600000), ahora), "hace 3 h");
  assert.equal(haceCuanto(new Date(ahora - 72 * 3600000), ahora), "hace 3 días");
  assert.equal(claseEstado("No responde"), "falta");
  assert.equal(claseEstado("Sin entregar"), "prestado");
});
