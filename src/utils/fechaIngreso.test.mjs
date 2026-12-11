import assert from "node:assert/strict";
import { test } from "node:test";
import { fechaIngresoDe, formatearFechaCorta, ingresosEnRango } from "./fechaIngreso.ts";

test("usa la fecha de ingreso y, si falta, el día de registro", () => {
  assert.equal(fechaIngresoDe({ fecha_ingreso: "2026-08-15" }), "2026-08-15");
  assert.equal(fechaIngresoDe({ fecha_registro: new Date(2026, 10, 1, 9).toISOString() }), "2026-11-01");
  assert.equal(fechaIngresoDe({}), null);
});

test("formatea DD/MM/AAAA", () => {
  assert.equal(formatearFechaCorta("2026-08-05"), "05/08/2026");
  assert.equal(formatearFechaCorta(null), "");
});

test("filtra por rango, agrupa por mes y cuenta los que no tienen fecha", () => {
  const r = ingresosEnRango(
    [
      { id: "EQ-3", fecha_ingreso: "2026-09-02" },
      { id: "EQ-1", fecha_ingreso: "2026-08-20" },
      { id: "EQ-2", fecha_ingreso: "2026-08-01" },
      { id: "EQ-4", fecha_ingreso: "2026-07-30" },
      { id: "EQ-5" },
    ],
    "2026-08-01",
    "2026-09-30"
  );
  assert.equal(r.total, 3);
  assert.equal(r.sinFecha, 1);
  assert.deepEqual(r.meses.map((m) => [m.mes, m.equipos.map((e) => e.id)]), [
    ["Agosto 2026", ["EQ-2", "EQ-1"]],
    ["Septiembre 2026", ["EQ-3"]],
  ]);
});
