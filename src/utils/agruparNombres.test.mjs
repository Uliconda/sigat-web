import assert from "node:assert/strict";
import { test } from "node:test";
import { agruparPorNombre, claveNombre, limpiarNombre } from "./agruparNombres.ts";

test("la clave ignora mayúsculas, acentos, signos y orden de palabras", () => {
  assert.equal(claveNombre("Proyector Epson"), claveNombre("EPSON  proyector"));
  assert.equal(claveNombre("Cámara-Web"), claveNombre("web camara"));
  assert.notEqual(claveNombre("Proyector Epson"), claveNombre("Proyector BenQ"));
});

test("limpia espacios repetidos", () => {
  assert.equal(limpiarNombre("  Silla   gris "), "Silla gris");
});

test("agrupa, ordena por ID y propone el nombre más usado", () => {
  const grupos = agruparPorNombre([
    { id: "EQ-10", nombre: "Proyector Epson" },
    { id: "EQ-2", nombre: "EPSON proyector" },
    { id: "EQ-3", nombre: "Proyector Epson" },
    { id: "EQ-4", nombre: "Laptop Dell" },
  ]);
  assert.deepEqual(
    grupos.map((g) => [g.nombre, g.variantes, g.equipos.map((e) => e.id)]),
    [
      ["Laptop Dell", ["Laptop Dell"], ["EQ-4"]],
      ["Proyector Epson", ["Proyector Epson", "EPSON proyector"], ["EQ-2", "EQ-3", "EQ-10"]],
    ]
  );
});
