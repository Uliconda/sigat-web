import type { MovimientoEquipo, TipoMovimiento } from "../types";

export const TIPOS_MOVIMIENTO: { tipo: TipoMovimiento; etiqueta: string; icono: string }[] = [
  { tipo: "prestamo", etiqueta: "Préstamos", icono: "📤" },
  { tipo: "devolucion", etiqueta: "Devoluciones", icono: "📥" },
  { tipo: "estado", etiqueta: "Estado", icono: "🔄" },
  { tipo: "ubicacion", etiqueta: "Ubicación", icono: "📍" },
  { tipo: "mantenimiento", etiqueta: "Mantenimiento", icono: "🛠️" },
];

export const CAMBIO_DE_POSEEDOR = "Cambio de quien tiene el equipo";

type Datos = Record<string, string | null | undefined> | null | undefined;

const texto = (valor: unknown): string | null => {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio || null;
};

/** Quién tiene (o tenía) el equipo, a partir de los datos guardados en el movimiento. */
export function poseedorDe(datos: Datos): string | null {
  const personal = texto(datos?.personal_nombre);
  if (personal) return `${personal} (personal administrativo)`;
  const alumno = texto(datos?.alumno_nombre);
  const matricula = texto(datos?.alumno_matricula);
  if (alumno) return matricula ? `${alumno} (${matricula})` : alumno;
  return texto(datos?.poseedor_actual) ?? matricula;
}

export function rutaUbicacion(datos: Datos): string {
  const partes = [datos?.edificio, datos?.espacio, datos?.area].map(texto).filter(Boolean);
  return partes.length ? partes.join(" › ") : "Sin ubicación";
}

export interface DescripcionMovimiento {
  icono: string;
  titulo: string;
  lineas: string[];
  nota: string | null;
}

const iconoDe = (tipo: TipoMovimiento) => TIPOS_MOVIMIENTO.find((t) => t.tipo === tipo)?.icono ?? "•";

export function describirMovimiento(m: Pick<MovimientoEquipo, "tipo" | "antes" | "despues" | "detalle" | "origen">): DescripcionMovimiento {
  const icono = iconoDe(m.tipo);
  const nota = texto(m.detalle);

  if (m.origen === "heredado") {
    const accion = texto(m.despues?.accion) ?? "Movimiento";
    return { icono, titulo: accion.charAt(0) + accion.slice(1).toLowerCase(), lineas: ["Registro anterior a la trazabilidad automática"], nota };
  }

  switch (m.tipo) {
    case "prestamo": {
      const ahora = poseedorDe(m.despues);
      if (nota === CAMBIO_DE_POSEEDOR) {
        return {
          icono,
          titulo: "Cambió quién tiene el equipo",
          lineas: [`${poseedorDe(m.antes) ?? "Sin registrar"} → ${ahora ?? "Sin registrar"}`],
          nota: null,
        };
      }
      const lineas = [`Se prestó a: ${ahora ?? "Sin registrar"}`];
      if (texto(m.despues?.responsiva_aceptada_en)) lineas.push("Aceptó la responsiva de cuidado del equipo");
      return { icono, titulo: "Préstamo", lineas, nota };
    }
    case "devolucion": {
      const lineas = [`Lo tenía: ${poseedorDe(m.antes) ?? "Sin registrar"}`];
      const condicion = texto(m.despues?.condicion_fisica);
      if (condicion) lineas.push(`Condición al devolver: ${condicion}`);
      return { icono, titulo: "Devolución", lineas, nota };
    }
    case "estado":
      return {
        icono,
        titulo: "Cambio de estado",
        lineas: [`${texto(m.antes?.estado) ?? "Sin estado"} → ${texto(m.despues?.estado) ?? "Sin estado"}`],
        nota,
      };
    case "ubicacion":
      if (!m.antes) {
        return { icono, titulo: "Ubicación inicial", lineas: [rutaUbicacion(m.despues)], nota: null };
      }
      return { icono, titulo: "Cambio de ubicación", lineas: [`${rutaUbicacion(m.antes)} → ${rutaUbicacion(m.despues)}`], nota };
    case "mantenimiento": {
      const tipo = texto(m.despues?.tipo_mantenimiento);
      const lineas: string[] = [];
      const antes = texto(m.antes?.condicion_fisica);
      const despues = texto(m.despues?.condicion_fisica);
      if (despues) lineas.push(antes && antes !== despues ? `Condición: ${antes} → ${despues}` : `Condición: ${despues}`);
      return { icono, titulo: tipo ? `Mantenimiento ${tipo.toLowerCase()}` : "Mantenimiento", lineas, nota };
    }
    default:
      return { icono, titulo: "Movimiento", lineas: [], nota };
  }
}
