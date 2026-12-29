import assert from "node:assert/strict";
import { test } from "node:test";
import { correoDe, errorIdentificador, esUsuarioDocente, usuarioDocente } from "./prestatario.ts";

test("arma el usuario del docente con el primer nombre y el primer apellido", () => {
  assert.equal(usuarioDocente("Juan Carlos", "Pérez López"), "d.juan.perez");
  assert.equal(usuarioDocente("  María ", " Muñoz "), "d.maria.munoz");
  assert.equal(usuarioDocente("Ana", "De la Cruz Soto"), "d.ana.delacruz");
  assert.equal(usuarioDocente("Ana", ""), "");
  assert.equal(usuarioDocente("", "Pérez"), "");
});

test("el alumno usa matrícula numérica y el docente su usuario", () => {
  assert.equal(errorIdentificador("alumno", "2314209"), null);
  assert.ok(errorIdentificador("alumno", "d.juan.perez"));
  assert.equal(errorIdentificador("docente", "d.juan.perez2"), null);
  assert.ok(errorIdentificador("docente", "juan.perez"));
});

test("distingue docentes y arma el correo", () => {
  assert.equal(esUsuarioDocente("d.juan.perez"), true);
  assert.equal(esUsuarioDocente("2314209"), false);
  assert.equal(correoDe("2314209"), "2314209@cesba-queretaro.edu.mx");
});
