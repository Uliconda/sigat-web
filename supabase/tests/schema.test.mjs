import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const schema = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(join(migrationsDir, file), "utf8"))
  .join("\n");
const db = new PGlite();

const ids = {
  superadmin: "00000000-0000-0000-0000-000000000001",
  admin: "00000000-0000-0000-0000-000000000002",
  usuario: "00000000-0000-0000-0000-000000000003",
};

let passed = 0;
let failed = 0;
function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failed++;
    console.log(`  ✘ ${name} ${detail}`);
  }
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;
async function as(role) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids[role] ?? ""]);
}
async function expectError(name, sql, params, pattern) {
  try {
    await db.query(sql, params);
    check(name, false, "(no lanzó error)");
  } catch (error) {
    check(name, pattern.test(error.message), `(mensaje: ${error.message})`);
  }
}
async function carpetaId(...ruta) {
  let parent = null;
  let id = null;
  for (const nombre of ruta) {
    const [row] = await rows(`select id from public.carpetas where parent_id is not distinct from $1 and nombre = $2`, [parent, nombre]);
    id = row?.id ?? null;
    parent = id;
  }
  return id;
}

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon;
  create role authenticated;
  create role service_role;
  create publication supabase_realtime;
`);

console.log("1. Esquema sobre una base vacía");
await db.exec(schema);
check("se aplica sin errores", true);

for (const [rol, id] of Object.entries(ids)) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await db.query(`insert into public.profiles (id, nombre, email, rol) values ($1, $2, $3, $4)`, [id, `Cuenta ${rol}`, `${rol}@sigat.mx`, rol]);
}
await db.exec(`
  alter table public.equipos disable trigger equipos_sync_carpetas;
  alter table public.equipos disable trigger equipos_a_preparar_estado;
  alter table public.equipos drop constraint equipos_estado_valido;
`);
for (const [id, data] of [
  ["EQ-001", { nombre: "Laptop Dell", categoria: "Cómputo", subcategoria: "Laptops", subSubcategoria: "Dell", estado: "PRESTADO" }],
  ["EQ-002", { nombre: "Laptop HP", categoria: "CÓMPUTO", subcategoria: "laptops ", subSubcategoria: "HP", estado: "DISPONIBLE" }],
  ["EQ-003", { nombre: "Proyector", categoria: "Audiovisual", estado: "Fuera de Servicio" }],
  ["MOB-1", { nombre: "Plantilla Sistema", categoria: "CÓMPUTO", subcategoria: "MONITORES", subSubcategoria: "GENERAL", estado: "SISTEMA", isTemplate: true }],
]) {
  await db.query(`insert into public.equipos (id, data) values ($1, $2)`, [id, data]);
}
await db.exec(`
  alter table public.equipos enable trigger equipos_sync_carpetas;
  alter table public.equipos enable trigger equipos_a_preparar_estado;
`);

console.log("2. Migración sobre datos existentes (volver a ejecutar el esquema)");
await db.exec(schema);
check("se aplica otra vez sin errores", true);
const rutas = (await rows(`
  select c1.nombre || '/' || c2.nombre || '/' || c3.nombre as ruta
  from public.carpetas c1
  join public.carpetas c2 on c2.parent_id = c1.id
  join public.carpetas c3 on c3.parent_id = c2.id
  order by 1`)).map((r) => r.ruta);
check("crea las carpetas de todos los equipos, normalizadas", JSON.stringify(rutas) === JSON.stringify([
  "AUDIOVISUAL/GENERAL/GENERAL", "CÓMPUTO/LAPTOPS/DELL", "CÓMPUTO/LAPTOPS/HP", "CÓMPUTO/MONITORES/GENERAL",
]), JSON.stringify(rutas));
check("elimina la plantilla y conserva su carpeta", (await rows(`select 1 from public.equipos where id = 'MOB-1'`)).length === 0);
const estados = Object.fromEntries((await rows(`select id, data->>'estado' as estado from public.equipos`)).map((r) => [r.id, r.estado]));
check("normaliza los estados históricos", estados["EQ-001"] === "Prestado" && estados["EQ-002"] === "Disponible", JSON.stringify(estados));

console.log("3. Idempotencia");
await db.exec(schema);
check("una tercera ejecución no duplica carpetas", (await rows(`select count(*)::int as n from public.carpetas`))[0].n === 9);

console.log("4. Trigger de carpetas");
await db.query(`insert into public.equipos (id, data) values ('EQ-004', '{"nombre":"Switch","categoria":"Redes","subcategoria":"Switches"}')`);
check("un equipo con carpeta nueva la crea sola", Boolean(await carpetaId("REDES", "SWITCHES", "GENERAL")));

console.log("5. Permisos de carpetas");
await as("usuario");
await expectError("un usuario normal no puede crear carpetas", `select public.crear_carpeta(null, 'X')`, [], /Solo un administrador/);
await expectError("un usuario normal no puede renombrar", `select public.renombrar_carpeta($1, 'X')`, [await carpetaId("CÓMPUTO")], /Solo un administrador/);

await as("admin");
console.log("6. Crear carpeta");
const computo = await carpetaId("CÓMPUTO");
await db.query(`select public.crear_carpeta($1, '  impresoras ')`, [computo]);
check("crea la subcategoría normalizada", Boolean(await carpetaId("CÓMPUTO", "IMPRESORAS")));
await expectError("no permite duplicados", `select public.crear_carpeta($1, 'Impresoras')`, [computo], /Ya existe/);
await expectError("no permite un cuarto nivel", `select public.crear_carpeta($1, 'X')`, [await carpetaId("CÓMPUTO", "LAPTOPS", "DELL")], /tres niveles/);

console.log("7. Renombrar carpeta");
await db.query(`select public.renombrar_carpeta($1, 'Portátiles')`, [await carpetaId("CÓMPUTO", "LAPTOPS")]);
const subs = (await rows(`select data->>'subcategoria' as sub from public.equipos where id in ('EQ-001','EQ-002') order by id`)).map((r) => r.sub);
check("actualiza la subcategoría de sus equipos", JSON.stringify(subs) === JSON.stringify(["PORTÁTILES", "PORTÁTILES"]), JSON.stringify(subs));
check("conserva las secciones dentro", Boolean(await carpetaId("CÓMPUTO", "PORTÁTILES", "HP")));
check("no deja la carpeta vieja", !(await carpetaId("CÓMPUTO", "LAPTOPS")));
await expectError("no permite renombrar a un nombre existente", `select public.renombrar_carpeta($1, 'MONITORES')`, [await carpetaId("CÓMPUTO", "PORTÁTILES")], /Ya existe/);
const otra = (await rows(`select data->>'subcategoria' as sub from public.equipos where id = 'EQ-004'`))[0].sub;
check("no toca equipos de otras categorías", otra === "Switches", otra);

console.log("8. Eliminar carpeta");
await db.query(`select public.eliminar_carpeta($1)`, [await carpetaId("CÓMPUTO", "PORTÁTILES", "DELL")]);
const seccion = (await rows(`select data->>'subSubcategoria' as s from public.equipos where id = 'EQ-001'`))[0].s;
check("sus equipos pasan a GENERAL", seccion === "GENERAL", seccion);
check("la carpeta desaparece", !(await carpetaId("CÓMPUTO", "PORTÁTILES", "DELL")));
check("se crea la ruta GENERAL que necesita el equipo", Boolean(await carpetaId("CÓMPUTO", "PORTÁTILES", "GENERAL")));
await expectError("GENERAL no se puede eliminar", `select public.eliminar_carpeta($1)`, [await carpetaId("AUDIOVISUAL", "GENERAL")], /GENERAL no se puede/);

console.log("9. Préstamos de un usuario normal (update_equipo)");
await as("usuario");
await db.query(`select public.update_equipo('EQ-002', '{"estado":"Prestado","alumno_nombre":"Ana"}')`);
check("puede prestar un equipo disponible", (await rows(`select data->>'estado' as e from public.equipos where id = 'EQ-002'`))[0].e === "Prestado");
await expectError("no puede editar otros campos", `select public.update_equipo('EQ-002', '{"nombre":"Otro"}')`, [], /No tienes permiso/);
await expectError("no puede dar de baja", `select public.update_equipo('EQ-002', '{"estado":"Fuera de Servicio"}')`, [], /administrador/);

console.log("10. Eliminar equipos (solo superadmin)");
await as("admin");
const eq3 = (await rows(`select data from public.equipos where id = 'EQ-003'`))[0].data;
await expectError("un admin no puede eliminar equipos", `select public.delete_equipo_if_unchanged('EQ-003', $1)`, [eq3], /superadministrador/);
await as("superadmin");
check("un superadmin sí puede", (await rows(`select public.delete_equipo_if_unchanged('EQ-003', $1) as ok`, [eq3]))[0].ok === true);

console.log("11. Historial con autor verificado");
await as("usuario");
await db.query(`insert into public.historial (id, data) values ('H-1', '{"accion":"PRÉSTAMO","admin":"Nombre Falso"}')`);
const h = (await rows(`select data from public.historial where id = 'H-1'`))[0].data;
check("reemplaza el nombre por el del perfil real", h.admin === "Cuenta usuario", h.admin);
check("guarda quién lo registró y cuándo", h.registrado_por === ids.usuario && Boolean(h.registrado_en));

console.log("12. next_equipo_id");
await expectError("un usuario normal no puede reservar IDs", `select public.next_equipo_id()`, [], /No autorizado/);
await as("admin");
const [{ id: siguiente }] = await rows(`select public.next_equipo_id() as id`);
check("continúa después del mayor EQ-XXX", siguiente === "EQ-005", siguiente);

console.log("13. Historial de cambios de carpetas");
const cambios = await rows(`
  select data from public.historial
  where data->>'tipo' = 'carpeta'
  order by (data->>'registrado_en')::timestamptz, id`);
const acciones = cambios.map((r) => r.data.accion);
check("registra crear, renombrar y eliminar", JSON.stringify(acciones) === JSON.stringify([
  "CARPETA CREADA", "CARPETA RENOMBRADA", "CARPETA ELIMINADA",
]), JSON.stringify(acciones));
const [creada, renombrada, eliminada] = cambios.map((r) => r.data);
check("la creación guarda la ruta completa", creada?.carpeta === "CÓMPUTO › IMPRESORAS", creada?.carpeta);
check("el renombre guarda la ruta anterior y los equipos afectados",
  renombrada?.carpeta === "CÓMPUTO › PORTÁTILES" && renombrada?.observaciones.includes("CÓMPUTO › LAPTOPS") && renombrada?.equiposAfectados === 2,
  JSON.stringify(renombrada));
check("la eliminación guarda cuántos equipos se reasignaron",
  eliminada?.carpeta === "CÓMPUTO › PORTÁTILES › DELL" && eliminada?.equiposAfectados === 1,
  JSON.stringify(eliminada));
check("el autor es la cuenta que hizo el cambio", cambios.every((r) => r.data.admin === "Cuenta admin"));
check("los intentos rechazados no dejan registro", cambios.length === 3);
check("incluye la fecha que usan los reportes de la web", cambios.every((r) => !Number.isNaN(Date.parse(r.data.fecha))));

console.log("14. Alertas de préstamos vencidos");
await as("");
const haceHoras = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
for (const [id, data] of [
  ["AL-1", { nombre: "Vencido", categoria: "Cómputo", estado: "Prestado", fecha_prestamo: haceHoras(50) }],
  ["AL-2", { nombre: "Reciente", categoria: "Cómputo", estado: "Prestado", fecha_prestamo: haceHoras(10) }],
  ["AL-3", { nombre: "Administrativo", categoria: "administrativos", estado: "Prestado", fecha_prestamo: haceHoras(72) }],
  ["AL-4", { nombre: "Ya avisado", categoria: "Cómputo", estado: "Prestado", alerta_enviada: true, fecha_prestamo: haceHoras(72) }],
  ["AL-5", { nombre: "Firestore", categoria: "Audio", estado: "PRESTADO", fecha_prestamo: { seconds: Math.floor(Date.now() / 1000) - 60 * 3600 } }],
  ["AL-6", { nombre: "Fecha rota", categoria: "Audio", estado: "Prestado", fecha_prestamo: "no es fecha" }],
  ["AL-7", { nombre: "Disponible", categoria: "Audio", estado: "Disponible", fecha_prestamo: haceHoras(99) }],
]) {
  await db.query(`insert into public.equipos (id, data) values ($1, $2)`, [id, data]);
}
const reclamados = (await rows(`select id from public.reclamar_prestamos_vencidos(48) order by id`)).map((r) => r.id);
check("reclama solo los préstamos de más de 48 h (ISO y Firestore)", JSON.stringify(reclamados) === JSON.stringify(["AL-1", "AL-5"]), JSON.stringify(reclamados));
const [al1] = await rows(`select data from public.equipos where id = 'AL-1'`);
check("los marca como No responde con alerta enviada", al1.data.estado === "No responde" && al1.data.alerta_enviada === true, JSON.stringify(al1.data));
check("una segunda ejecución no los vuelve a reclamar", (await rows(`select * from public.reclamar_prestamos_vencidos(48)`)).length === 0);
check("liberar devuelve el equipo a Prestado", (await rows(`select public.liberar_alerta_prestamo('AL-1') as ok`))[0].ok === true);
check("liberado, se vuelve a reclamar en la siguiente revisión",
  JSON.stringify((await rows(`select id from public.reclamar_prestamos_vencidos(48)`)).map((r) => r.id)) === '["AL-1"]');
check("no libera un equipo que ya cambió", (await rows(`select public.liberar_alerta_prestamo('AL-2') as ok`))[0].ok === false);

await db.query(`update public.equipos set data = data || '{"estado":"Disponible"}' where id = 'AL-4'`);
const [al4] = await rows(`select data from public.equipos where id = 'AL-4'`);
check("al devolver el equipo se reinicia la alerta", al4.data.alerta_enviada === false, JSON.stringify(al4.data));
await db.query(`update public.equipos set data = data || '{"alerta_enviada":true}' where id = 'AL-7'`);
await db.query(`update public.equipos set data = data || '{"estado":"Prestado"}' where id = 'AL-7'`);
const [al7] = await rows(`select data from public.equipos where id = 'AL-7'`);
check("un préstamo nuevo empieza sin alerta", al7.data.alerta_enviada === false, JSON.stringify(al7.data));
await db.query(`update public.equipos set data = data || '{"estado":"Prestado","alerta_enviada":true}' where id = 'AL-1'`);
const [al1b] = await rows(`select data from public.equipos where id = 'AL-1'`);
check("retirar una falta conserva la alerta enviada", al1b.data.alerta_enviada === true, JSON.stringify(al1b.data));

await db.exec(`set role authenticated`);
await expectError("una cuenta de la app no puede reclamar alertas", `select * from public.reclamar_prestamos_vencidos(48)`, [], /permission denied/);
await expectError("una cuenta de la app no puede liberar alertas", `select public.liberar_alerta_prestamo('AL-1')`, [], /permission denied/);
await db.exec(`reset role`);
await db.exec(`set role service_role`);
check("la clave de servicio sí puede ejecutarlas", Array.isArray(await rows(`select * from public.reclamar_prestamos_vencidos(48)`)));
await db.exec(`reset role`);

console.log("15. Estados con valores fijos");
await as("");
const estadoDe = async (id) => (await rows(`select data->>'estado' as e from public.equipos where id = $1`, [id]))[0]?.e;
check("la restricción quedó activa tras migrar datos antiguos",
  (await rows(`select 1 from pg_constraint where conname = 'equipos_estado_valido' and convalidated`)).length === 1);
await db.query(`insert into public.equipos (id, data) values ('ES-1', '{"nombre":"Sin estado"}')`);
check("un equipo nuevo sin estado queda Disponible", (await estadoDe("ES-1")) === "Disponible");
await db.query(`insert into public.equipos (id, data) values ('ES-2', '{"nombre":"Mayúsculas","estado":" PRESTADO "}')`);
check("normaliza variantes al guardar", (await estadoDe("ES-2")) === "Prestado");
await db.query(`update public.equipos set data = data || '{"estado":"fuera de servicio"}' where id = 'ES-2'`);
check("también al actualizar", (await estadoDe("ES-2")) === "Fuera de Servicio");
await expectError("rechaza un estado inventado",
  `insert into public.equipos (id, data) values ('ES-3', '{"estado":"Perdido"}')`, [], /equipos_estado_valido/);
await expectError("rechaza borrar el estado de un equipo existente",
  `update public.equipos set data = data - 'estado' where id = 'ES-1'`, [], /equipos_estado_valido/);
await expectError("rechaza un estado que no es texto",
  `update public.equipos set data = data || '{"estado":5}' where id = 'ES-1'`, [], /equipos_estado_valido/);
await as("admin");
await expectError("update_equipo también respeta la restricción",
  `select public.update_equipo('ES-1', '{"estado":"Robado"}')`, [], /equipos_estado_valido/);
await db.query(`select public.update_equipo('ES-1', '{"estado":"prestado"}')`);
check("update_equipo guarda el estado normalizado", (await estadoDe("ES-1")) === "Prestado");
await as("");

console.log("16. Límites de recuperación de contraseña");
await as("");
const solicitar = async (email, ip) =>
  (await rows(`select public.registrar_solicitud_recuperacion($1, $2) as ok`, [email, ip]))[0].ok;
check("la primera solicitud se permite", (await solicitar("Ana@Demo.mx", "10.0.0.1")) === true);
check("otra en el mismo minuto se rechaza (sin importar mayúsculas)", (await solicitar(" ana@demo.mx ", "10.0.0.2")) === false);
await db.exec(`update public.solicitudes_recuperacion set creada_en = creada_en - interval '2 minutes'`);
check("pasado un minuto se vuelve a permitir", (await solicitar("ana@demo.mx", "10.0.0.1")) === true);
for (let i = 0; i < 3; i++) {
  await db.exec(`update public.solicitudes_recuperacion set creada_en = creada_en - interval '2 minutes'`);
  await solicitar("ana@demo.mx", "10.0.0.1");
}
await db.exec(`update public.solicitudes_recuperacion set creada_en = creada_en - interval '2 minutes'`);
check("la sexta en una hora se rechaza", (await solicitar("ana@demo.mx", "10.0.0.1")) === false);
check("el correo se guarda como hash, no en claro",
  (await rows(`select count(*)::int as n from public.solicitudes_recuperacion where email_hash like '%@%'`))[0].n === 0);
for (let i = 0; i < 20; i++) await solicitar(`u${i}@demo.mx`, "10.9.9.9");
check("más de 20 por hora desde una IP se rechazan", (await solicitar("otro@demo.mx", "10.9.9.9")) === false);
await db.exec(`update public.solicitudes_recuperacion set creada_en = now() - interval '2 days'`);
await solicitar("limpia@demo.mx", null);
check("borra los intentos de más de un día",
  (await rows(`select count(*)::int as n from public.solicitudes_recuperacion`))[0].n === 1);
check("devuelve el nombre del perfil para el saludo",
  (await rows(`select public.nombre_para_recuperacion(' ADMIN@sigat.mx ') as n`))[0].n === "Cuenta admin");
await db.exec(`set role authenticated`);
await expectError("una cuenta de la app no puede leer los intentos",
  `select * from public.solicitudes_recuperacion`, [], /permission denied/);
await expectError("ni consultar nombres por correo",
  `select public.nombre_para_recuperacion('admin@sigat.mx')`, [], /permission denied/);
await db.exec(`reset role`);

console.log("17. Edificios y espacios");
const ubicacion = async (id) => {
  const [row] = await rows(`select (data->'edificio')::text as e, (data->'espacio')::text as s from public.equipos where id = $1`, [id]);
  return [row?.e, row?.s].map((v) => (v == null ? "(sin clave)" : JSON.parse(v)));
};
const edificioId = async (nombre) => (await rows(`select id from public.edificios where nombre = $1`, [nombre]))[0]?.id ?? null;
const espacioId = async (edificio, nombre) =>
  (await rows(`select s.id from public.espacios s join public.edificios e on e.id = s.edificio_id where e.nombre = $1 and s.nombre = $2`, [edificio, nombre]))[0]?.id ?? null;

await as("");
check("los equipos anteriores no reciben ubicación", JSON.stringify(await ubicacion("EQ-002")) === '["(sin clave)","(sin clave)"]');
await db.query(`insert into public.equipos (id, data) values ('UB-1', '{"nombre":"Laptop","edificio":"  edificio   a ","espacio":"aula 3"}')`);
check("normaliza el edificio y el espacio al guardar", JSON.stringify(await ubicacion("UB-1")) === '["EDIFICIO A","AULA 3"]', JSON.stringify(await ubicacion("UB-1")));
check("un equipo con ubicación nueva la agrega al catálogo", Boolean(await espacioId("EDIFICIO A", "AULA 3")));
await db.query(`insert into public.equipos (id, data) values ('UB-2', '{"nombre":"Proyector","edificio":"","espacio":"Aula 9"}')`);
check("sin edificio, el espacio se borra", JSON.stringify(await ubicacion("UB-2")) === "[null,null]", JSON.stringify(await ubicacion("UB-2")));
await expectError("rechaza un edificio que no es texto",
  `insert into public.equipos (id, data) values ('UB-X', '{"edificio":5}')`, [], /debe ser texto/);

await as("usuario");
await expectError("un usuario normal no puede crear edificios", `select public.crear_edificio('B')`, [], /Solo un administrador/);
await expectError("ni asignar ubicaciones", `select public.asignar_ubicacion(array['UB-1'], 'B', null)`, [], /Solo un administrador/);
await expectError("ni cambiarla con update_equipo", `select public.update_equipo('UB-1', '{"edificio":"B"}')`, [], /No tienes permiso/);

await as("admin");
const edB = (await rows(`select public.crear_edificio(' Edificio  b ') as id`))[0].id;
check("crea un edificio normalizado", (await edificioId("EDIFICIO B")) === edB);
await expectError("no permite edificios duplicados", `select public.crear_edificio('edificio b')`, [], /Ya existe/);
await db.query(`select public.crear_espacio($1, 'Laboratorio 1')`, [edB]);
await expectError("no permite espacios duplicados en el mismo edificio", `select public.crear_espacio($1, 'LABORATORIO 1')`, [edB], /Ya existe/);

const asignados = (await rows(`select public.asignar_ubicacion(array['UB-1','UB-2','EQ-002'], 'Edificio B', 'laboratorio 1') as n`))[0].n;
check("la asignación masiva cambia todos los equipos", asignados === 3, String(asignados));
check("y los deja normalizados", JSON.stringify(await ubicacion("EQ-002")) === '["EDIFICIO B","LABORATORIO 1"]', JSON.stringify(await ubicacion("EQ-002")));
check("repetirla no cuenta equipos que ya estaban ahí",
  (await rows(`select public.asignar_ubicacion(array['UB-1'], 'EDIFICIO B', 'LABORATORIO 1') as n`))[0].n === 0);

const renombrados = (await rows(`select public.renombrar_espacio($1, 'Lab de Redes') as n`, [await espacioId("EDIFICIO B", "LABORATORIO 1")]))[0].n;
check("renombrar un espacio actualiza sus equipos", renombrados === 3 && JSON.stringify(await ubicacion("UB-2")) === '["EDIFICIO B","LAB DE REDES"]');
await db.query(`select public.renombrar_edificio($1, 'Edificio Central')`, [edB]);
check("renombrar un edificio actualiza sus equipos", JSON.stringify(await ubicacion("UB-1")) === '["EDIFICIO CENTRAL","LAB DE REDES"]');
check("conserva sus espacios", Boolean(await espacioId("EDIFICIO CENTRAL", "LAB DE REDES")));
await expectError("no permite renombrar a un edificio existente", `select public.renombrar_edificio($1, 'Edificio A')`, [edB], /Ya existe/);

await db.query(`select public.eliminar_espacio($1)`, [await espacioId("EDIFICIO CENTRAL", "LAB DE REDES")]);
check("eliminar un espacio deja sus equipos en el edificio", JSON.stringify(await ubicacion("UB-1")) === '["EDIFICIO CENTRAL",null]');
await db.query(`select public.eliminar_edificio($1)`, [edB]);
check("eliminar un edificio deja sus equipos sin edificio", JSON.stringify(await ubicacion("EQ-002")) === "[null,null]");
check("y lo quita del catálogo", !(await edificioId("EDIFICIO CENTRAL")));

const cambiosUbicacion = (await rows(`select data from public.historial where data->>'tipo' = 'edificio' order by (data->>'registrado_en')::timestamptz, id`)).map((r) => r.data);
check("registra los cambios en el historial con tipo edificio", JSON.stringify(cambiosUbicacion.map((d) => d.accion)) === JSON.stringify([
  "EDIFICIO CREADO", "ESPACIO CREADO", "UBICACIÓN ASIGNADA", "ESPACIO RENOMBRADO", "EDIFICIO RENOMBRADO", "ESPACIO ELIMINADO", "EDIFICIO ELIMINADO",
]), JSON.stringify(cambiosUbicacion.map((d) => d.accion)));
check("con el autor verificado", cambiosUbicacion.every((d) => d.admin === "Cuenta admin"));

await db.exec(`set role authenticated`);
await expectError("la app no puede escribir el catálogo directamente", `insert into public.edificios (nombre) values ('X')`, [], /permission denied/);
await db.exec(`reset role`);
await as("");

console.log("18. Departamentos / áreas");
const ubic3 = async (id) => {
  const [row] = await rows(`select (data->'edificio')::text as e, (data->'espacio')::text as s, (data->'area')::text as a from public.equipos where id = $1`, [id]);
  return JSON.stringify([row?.e, row?.s, row?.a].map((v) => (v == null ? "(sin clave)" : JSON.parse(v))));
};
const areaId = async (edificio, espacio, nombre) =>
  (await rows(`select a.id from public.areas a join public.espacios s on s.id = a.espacio_id join public.edificios e on e.id = s.edificio_id
    where e.nombre = $1 and s.nombre = $2 and a.nombre = $3`, [edificio, espacio, nombre]))[0]?.id ?? null;

await as("");
await db.query(`insert into public.equipos (id, data) values ('AR-1', '{"nombre":"PC","edificio":"Rectoría","espacio":"planta baja","area":" contabilidad "}')`);
check("normaliza el área al guardar", (await ubic3("AR-1")) === '["RECTORÍA","PLANTA BAJA","CONTABILIDAD"]', await ubic3("AR-1"));
check("un área nueva se agrega al catálogo", Boolean(await areaId("RECTORÍA", "PLANTA BAJA", "CONTABILIDAD")));
await db.query(`insert into public.equipos (id, data) values ('AR-2', '{"nombre":"PC","edificio":"Rectoría","espacio":"","area":"Caja"}')`);
check("sin espacio, el área se borra", (await ubic3("AR-2")) === '["RECTORÍA",null,null]', await ubic3("AR-2"));
check("y no se agrega al catálogo", (await rows(`select 1 from public.areas where nombre = 'CAJA'`)).length === 0);
await db.query(`insert into public.equipos (id, data) values ('AR-3', '{"nombre":"PC","edificio":"Rectoría","espacio":"Planta baja"}')`);
check("los equipos sin clave area no la reciben", (await ubic3("AR-3")) === '["RECTORÍA","PLANTA BAJA","(sin clave)"]', await ubic3("AR-3"));
await expectError("rechaza un área que no es texto",
  `insert into public.equipos (id, data) values ('AR-X', '{"edificio":"A","espacio":"B","area":[1]}')`, [], /área debe ser texto/);

await as("usuario");
await expectError("un usuario normal no puede crear áreas",
  `select public.crear_area($1, 'X')`, [await espacioId("RECTORÍA", "PLANTA BAJA")], /Solo un administrador/);

await as("admin");
const espPB = await espacioId("RECTORÍA", "PLANTA BAJA");
await db.query(`select public.crear_area($1, 'Recursos  humanos')`, [espPB]);
check("crea un área normalizada", Boolean(await areaId("RECTORÍA", "PLANTA BAJA", "RECURSOS HUMANOS")));
await expectError("no permite áreas duplicadas en el mismo espacio", `select public.crear_area($1, 'recursos humanos')`, [espPB], /Ya existe/);

const asig = (await rows(`select public.asignar_ubicacion(array['AR-2','AR-3'], 'Rectoría', 'Planta baja', 'Recursos humanos') as n`))[0].n;
check("la asignación masiva pone el área", asig === 2 && (await ubic3("AR-3")) === '["RECTORÍA","PLANTA BAJA","RECURSOS HUMANOS"]', await ubic3("AR-3"));
check("sin área (parámetro omitido) la quita",
  (await rows(`select public.asignar_ubicacion(array['AR-2'], 'Rectoría', 'Planta baja') as n`))[0].n === 1
  && (await ubic3("AR-2")) === '["RECTORÍA","PLANTA BAJA",null]', await ubic3("AR-2"));

await db.query(`select public.renombrar_area($1, 'Contraloría')`, [await areaId("RECTORÍA", "PLANTA BAJA", "CONTABILIDAD")]);
check("renombrar un área actualiza sus equipos", (await ubic3("AR-1")) === '["RECTORÍA","PLANTA BAJA","CONTRALORÍA"]', await ubic3("AR-1"));
await db.query(`select public.renombrar_espacio($1, 'Planta 1')`, [espPB]);
check("renombrar el espacio conserva el área", (await ubic3("AR-1")) === '["RECTORÍA","PLANTA 1","CONTRALORÍA"]'
  && Boolean(await areaId("RECTORÍA", "PLANTA 1", "CONTRALORÍA")), await ubic3("AR-1"));
await db.query(`select public.eliminar_area($1)`, [await areaId("RECTORÍA", "PLANTA 1", "CONTRALORÍA")]);
check("eliminar un área deja sus equipos en el espacio", (await ubic3("AR-1")) === '["RECTORÍA","PLANTA 1",null]', await ubic3("AR-1"));
await db.query(`select public.eliminar_espacio($1)`, [espPB]);
check("eliminar el espacio quita también el área", (await ubic3("AR-3")) === '["RECTORÍA",null,null]', await ubic3("AR-3"));
check("y borra sus áreas del catálogo", (await rows(`select 1 from public.areas where nombre = 'RECURSOS HUMANOS'`)).length === 0);
check("registra los cambios de áreas en el historial",
  (await rows(`select 1 from public.historial where data->>'accion' in ('ÁREA CREADA','ÁREA RENOMBRADA','ÁREA ELIMINADA')`)).length === 3);

await db.exec(`set role authenticated`);
await expectError("la app no puede escribir áreas directamente", `insert into public.areas (espacio_id, nombre) values ($1, 'X')`, [espPB], /permission denied/);
await db.exec(`reset role`);
await as("");

console.log("Trazabilidad de equipos (movimientos_equipo)");
const movs = async (id) => rows(
  `select tipo, antes, despues, detalle, realizado_por_nombre, fecha_evento, origen
   from public.movimientos_equipo where equipo_id = $1 order by fecha_registro, fecha_evento`, [id]);
const ultimo = async (id) => (await movs(id)).at(-1);

await as("admin");
await db.query(`insert into public.equipos (id, data) values ('TR-1', '{"nombre":"Laptop Lenovo","categoria":"Cómputo","estado":"Disponible","edificio":"Rectoría","espacio":"Planta baja"}')`);
let m = await movs("TR-1");
check("al dar de alta con ubicación registra la ubicación inicial",
  m.length === 1 && m[0].tipo === "ubicacion" && m[0].despues.edificio === "RECTORÍA" && m[0].detalle === "Ubicación inicial", JSON.stringify(m));

await as("usuario");
const hace2h = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
await db.query(`select public.update_equipo('TR-1', $1)`, [{ estado: "Prestado", alumno_nombre: "Ana López", alumno_matricula: "A001", fecha_prestamo: hace2h, responsiva_aceptada_en: hace2h }]);
let u = await ultimo("TR-1");
check("un préstamo de un usuario normal queda registrado con quién lo tiene",
  u.tipo === "prestamo" && u.despues.alumno_nombre === "Ana López" && u.despues.alumno_matricula === "A001"
  && u.realizado_por_nombre === "Cuenta usuario", JSON.stringify(u));
check("un usuario normal puede enviar la responsiva y queda en el préstamo",
  Math.abs(new Date(u.despues.responsiva_aceptada_en).getTime() - new Date(hace2h).getTime()) < 1000, JSON.stringify(u.despues));
check("el préstamo usa la fecha real que mandó la app (offline)",
  Math.abs(new Date(u.fecha_evento).getTime() - new Date(hace2h).getTime()) < 1000, String(u.fecha_evento));

await db.query(`select public.update_equipo('TR-1', $1)`, [{ estado: "Disponible", condicion_fisica: "Buena" }]);
u = await ultimo("TR-1");
check("la devolución guarda quién lo tenía y la condición física",
  u.tipo === "devolucion" && u.antes.alumno_nombre === "Ana López" && u.despues.condicion_fisica === "Buena", JSON.stringify(u));

await as("admin");
await db.query(`select public.update_equipo('TR-1', '{"estado":"Fuera de Servicio"}')`);
u = await ultimo("TR-1");
check("otros cambios de estado se registran como estado",
  u.tipo === "estado" && u.antes.estado === "Disponible" && u.despues.estado === "Fuera de Servicio", JSON.stringify(u));

const revision = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
await db.query(`select public.update_equipo('TR-1', $1)`, [{ fecha_revision: revision, observacion_revision: "Cambio de disco", condicion_fisica: "Regular", tipo_mantenimiento: "Correctivo" }]);
u = await ultimo("TR-1");
check("el mantenimiento se registra con el trabajo realizado y su fecha",
  u.tipo === "mantenimiento" && u.detalle === "Cambio de disco" && u.despues.condicion_fisica === "Regular" && u.despues.tipo_mantenimiento === "Correctivo"
  && Math.abs(new Date(u.fecha_evento).getTime() - new Date(revision).getTime()) < 1000, JSON.stringify(u));

const antesDeEditar = (await movs("TR-1")).length;
await db.query(`select public.update_equipo('TR-1', '{"marca":"Lenovo"}')`);
check("editar otros campos no genera movimientos", (await movs("TR-1")).length === antesDeEditar);

await db.query(`select public.asignar_ubicacion(array['TR-1'], 'Biblioteca', 'Sala 1')`);
u = await ultimo("TR-1");
check("la asignación de ubicación registra origen y destino",
  u.tipo === "ubicacion" && u.antes.edificio === "RECTORÍA" && u.despues.edificio === "BIBLIOTECA" && u.despues.espacio === "SALA 1", JSON.stringify(u));

const antesDeRenombrar = (await movs("TR-1")).length;
const [biblio] = await rows(`select id from public.edificios where nombre = 'BIBLIOTECA'`);
await db.query(`select public.renombrar_edificio($1, 'Biblioteca central')`, [biblio.id]);
check("renombrar el edificio en el catálogo no cuenta como movimiento", (await movs("TR-1")).length === antesDeRenombrar);

const enCincoDias = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
await db.query(`select public.update_equipo('TR-1', $1)`, [{ estado: "Prestado", poseedor_actual: "Juan", fecha_prestamo: enCincoDias }]);
u = await ultimo("TR-1");
check("una fecha futura enviada por la app se reemplaza por la del servidor",
  u.tipo === "prestamo" && new Date(u.fecha_evento).getTime() <= Date.now() + 1000, String(u.fecha_evento));
check("la responsiva de un préstamo anterior no cuenta para el siguiente", !("responsiva_aceptada_en" in u.despues), JSON.stringify(u.despues));
await db.query(`select public.update_equipo('TR-1', '{"poseedor_actual":"Pedro"}')`);
u = await ultimo("TR-1");
check("cambiar quién tiene un equipo prestado queda registrado",
  u.tipo === "prestamo" && u.antes.poseedor_actual === "Juan" && u.despues.poseedor_actual === "Pedro", JSON.stringify(u));

const [persona] = await rows(`insert into public.personal_administrativo (nombre) values ('María Pérez') returning id`);
await db.query(`select public.update_equipo('TR-1', $1)`, [{ personal_id: persona.id }]);
u = await ultimo("TR-1");
check("un préstamo a personal guarda también su nombre",
  u.tipo === "prestamo" && u.despues.personal_id === persona.id && u.despues.personal_nombre === "María Pérez", JSON.stringify(u));

await db.exec(`set role authenticated`);
check("un admin puede leer los movimientos", (await rows(`select 1 from public.movimientos_equipo where equipo_id = 'TR-1'`)).length > 0);
await expectError("ni un admin puede escribir movimientos a mano",
  `insert into public.movimientos_equipo (equipo_id, tipo) values ('TR-1', 'estado')`, [], /permission denied/);
await as("usuario");
check("un usuario normal no ve los movimientos", (await rows(`select 1 from public.movimientos_equipo`)).length === 0);
await expectError("un usuario normal no puede borrar movimientos",
  `delete from public.movimientos_equipo`, [], /permission denied/);
await db.exec(`reset role`);
await as("");

await db.query(`insert into public.historial (id, data, fecha) values
  ('H-OLD-1', '{"idEquipo":"TR-OLD","nombreEquipo":"Cámara","accion":"PRÉSTAMO","admin":"Admin viejo","observaciones":"Desde la app"}', '2026-01-10T10:00:00Z'),
  ('H-OLD-2', '{"idEquipo":"TR-OLD","accion":"CAMBIO DE NOMBRE"}', '2026-01-11T10:00:00Z'),
  ('H-OLD-3', '{"tipo":"edificio","accion":"EDIFICIO CREADO"}', '2026-01-12T10:00:00Z')`);
await db.exec(schema);
await db.exec(schema);
m = await movs("TR-OLD");
check("copia una sola vez los préstamos del historial anterior, marcados como heredados",
  m.length === 1 && m[0].tipo === "prestamo" && m[0].origen === "heredado" && m[0].realizado_por_nombre === "Admin viejo"
  && new Date(m[0].fecha_evento).toISOString() === "2026-01-10T10:00:00.000Z", JSON.stringify(m));
await as("");

console.log(`\n${passed} correctas, ${failed} fallidas`);
process.exit(failed ? 1 : 0);
