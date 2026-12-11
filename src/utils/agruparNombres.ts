export interface ConNombre {
  id: string;
  nombre?: string;
}

export interface GrupoNombre<T extends ConNombre> {
  clave: string;
  nombre: string;
  variantes: string[];
  equipos: T[];
}

export const limpiarNombre = (nombre: unknown) => String(nombre ?? "").replace(/\s+/g, " ").trim();

export function claveNombre(nombre: unknown): string {
  return limpiarNombre(nombre)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");
}

const porId = (a: ConNombre, b: ConNombre) =>
  (a.id || "").localeCompare(b.id || "", "es", { numeric: true, sensitivity: "base" });

export function agruparPorNombre<T extends ConNombre>(equipos: T[]): GrupoNombre<T>[] {
  const grupos = new Map<string, T[]>();
  for (const equipo of equipos) {
    const clave = claveNombre(equipo.nombre);
    const lista = grupos.get(clave);
    if (lista) lista.push(equipo);
    else grupos.set(clave, [equipo]);
  }

  return [...grupos.entries()]
    .map(([clave, lista]) => {
      const conteo = new Map<string, number>();
      for (const e of lista) {
        const nombre = limpiarNombre(e.nombre);
        conteo.set(nombre, (conteo.get(nombre) ?? 0) + 1);
      }
      const variantes = [...conteo.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
        .map(([nombre]) => nombre);
      return { clave, nombre: variantes[0] || "(Sin nombre)", variantes, equipos: [...lista].sort(porId) };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true, sensitivity: "base" }));
}
