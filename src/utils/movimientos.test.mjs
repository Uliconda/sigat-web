import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMBIO_DE_POSEEDOR, describirMovimiento, poseedorDe, rutaUbicacion } from "./movimientos.ts";

const mov = (datos) => ({ antes: null, despues: null, detalle: null, origen: "sistema", ...datos });

test("identifica a quién tiene el equipo: personal, alumno o poseedor", () => {
  assert.equal(poseedorDe({ personal_id: "x", personal_nombre: "María" }), "María (personal administrativo)");
  assert.equal(poseedorDe({ alumno_nombre: "Ana", alumno_matricula: "A1" }), "Ana (A1)");
  assert.equal(poseedorDe({ poseedor_actual: "Juan" }), "Juan");
  assert.equal(poseedorDe({ estado: "Prestado" }), null);
});

test("arma la ruta de ubicación", () => {
  assert.equal(rutaUbicacion({ edificio: "RECTORÍA", espacio: "PLANTA BAJA", area: null }), "RECTORÍA › PLANTA BAJA");
  assert.equal(rutaUbicacion({ edificio: null }), "Sin ubicación");
});

test("describe préstamos, devoluciones y cambios de poseedor", () => {
  assert.deepEqual(describirMovimiento(mov({ tipo: "prestamo", despues: { alumno_nombre: "Ana" } })).lineas, ["Se prestó a: Ana"]);
  const cambio = describirMovimiento(mov({
    tipo: "prestamo", antes: { poseedor_actual: "Juan" }, despues: { poseedor_actual: "Pedro" }, detalle: CAMBIO_DE_POSEEDOR,
  }));
  assert.equal(cambio.titulo, "Cambió quién tiene el equipo");
  assert.deepEqual(cambio.lineas, ["Juan → Pedro"]);
  assert.equal(cambio.nota, null);
  const devolucion = describirMovimiento(mov({ tipo: "devolucion", antes: { alumno_nombre: "Ana" }, despues: { condicion_fisica: "Buena" } }));
  assert.deepEqual(devolucion.lineas, ["Lo tenía: Ana", "Condición al devolver: Buena"]);
});

test("indica si se aceptó la responsiva en el préstamo", () => {
  assert.deepEqual(describirMovimiento(mov({ tipo: "prestamo", despues: { alumno_nombre: "Ana", responsiva_aceptada_en: "2026-12-11T10:00:00Z" } })).lineas,
    ["Se prestó a: Ana", "Aceptó la responsiva de cuidado del equipo"]);
});

test("describe estado, ubicación y mantenimiento", () => {
  assert.deepEqual(describirMovimiento(mov({ tipo: "estado", antes: { estado: "Disponible" }, despues: { estado: "Fuera de Servicio" } })).lineas,
    ["Disponible → Fuera de Servicio"]);
  assert.equal(describirMovimiento(mov({ tipo: "ubicacion", despues: { edificio: "A" } })).titulo, "Ubicación inicial");
  assert.deepEqual(describirMovimiento(mov({ tipo: "ubicacion", antes: { edificio: "A" }, despues: { edificio: "B", espacio: "S1" } })).lineas,
    ["A → B › S1"]);
  const mant = describirMovimiento(mov({
    tipo: "mantenimiento", antes: { condicion_fisica: "Mala" }, despues: { condicion_fisica: "Buena", tipo_mantenimiento: "Correctivo" }, detalle: "Cambio de disco",
  }));
  assert.equal(mant.titulo, "Mantenimiento correctivo");
  assert.deepEqual(mant.lineas, ["Condición: Mala → Buena"]);
  assert.equal(mant.nota, "Cambio de disco");
});

test("los registros heredados muestran la acción original", () => {
  const d = describirMovimiento(mov({ tipo: "estado", despues: { accion: "BAJA" }, detalle: "Motivo: roto", origen: "heredado" }));
  assert.equal(d.titulo, "Baja");
  assert.equal(d.nota, "Motivo: roto");
});
