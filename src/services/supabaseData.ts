import { supabase } from "../config/supabase";
import type {
  AccionNotificacion,
  Asignacion,
  Area,
  Edificio,
  Equipo,
  EquipoData,
  EquipoRow,
  Espacio,
  Historial,
  HistorialData,
  HistorialRow,
  MovimientoEquipo,
  Perfil,
  PerfilRow,
  Personal,
  ResultadoNotificacion,
  Rol,
} from "../types";
import { errorDeFuncion } from "../utils/errores";
import { crearSuscripcionCompartida, type CambioTiempoReal, type OpcionesSuscripcion } from "./realtimeStore";

function throwIfError(error: unknown): void {
  if (error) throw error;
}

function mapRecord<Data extends object>(record: { id: string; data: Data }): Data & { id: string } {
  return { ...record.data, id: record.id };
}

type ConsultaTabla = ReturnType<ReturnType<typeof supabase.from>["select"]>;

interface OpcionesTabla<Fila, Salida> extends Omit<OpcionesSuscripcion<Fila, Salida>, "cargar" | "conectar"> {
  columnas?: string;
  filtrar?: (consulta: ConsultaTabla) => ConsultaTabla;
}

let canalesCreados = 0;
function idCanal(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  canalesCreados += 1;
  return `${Date.now().toString(36)}-${canalesCreados}-${Math.random().toString(36).slice(2, 10)}`;
}

function tablaEnTiempoReal<Fila extends object, Salida>(
  table: string,
  { columnas = "*", filtrar = (consulta) => consulta, ...opciones }: OpcionesTabla<Fila, Salida>
) {
  return crearSuscripcionCompartida<Fila, Salida>({
    ...opciones,
    cargar: async () => {
      const { data, error } = await filtrar(supabase.from(table).select(columnas));
      throwIfError(error);
      return (data ?? []) as unknown as Fila[];
    },
    conectar: (onCambio, onEstado) => {
      const channel = supabase
        .channel(`${table}-cambios-${idCanal()}`)
        .on("postgres_changes", { event: "*", schema: "public", table }, (payload) =>
          onCambio(payload as unknown as CambioTiempoReal<Fila>)
        )
        .subscribe(onEstado);
      return () => void supabase.removeChannel(channel);
    },
  });
}

function mapProfile(profile: PerfilRow): Perfil {
  return {
    id: profile.id,
    firebase_uid: profile.firebase_uid,
    nombre: profile.nombre,
    email: profile.email,
    rol: profile.rol,
    must_change_password: profile.must_change_password,
    createdAt: profile.created_at,
  };
}

const COLUMNAS_PERFIL = "id, firebase_uid, nombre, email, rol, must_change_password, created_at";

export const DIAS_HISTORIAL_DASHBOARD = 90;
const inicioHistorial = () => new Date(Date.now() - DIAS_HISTORIAL_DASHBOARD * 24 * 60 * 60 * 1000);

export const subscribeToEquipos = tablaEnTiempoReal<EquipoRow, Equipo>("equipos", { mapear: mapRecord });

export const subscribeToHistorial = tablaEnTiempoReal<HistorialRow, Historial>("historial", {
  columnas: "id, fecha, data",
  filtrar: (consulta) => consulta.gte("fecha", inicioHistorial().toISOString()),
  incluir: (fila) => Boolean(fila.fecha) && new Date(fila.fecha as string) >= inicioHistorial(),
  mapear: mapRecord,
});

export const subscribeToProfiles = tablaEnTiempoReal<PerfilRow, Perfil>("profiles", {
  columnas: COLUMNAS_PERFIL,
  mapear: mapProfile,
});

export const subscribeToPersonal = tablaEnTiempoReal<Personal, Personal>("personal_administrativo", {
  columnas: "id, nombre, departamento, fecha_ingreso, fecha_termino, conducta, conducta_notas",
});

export const subscribeToAsignaciones = tablaEnTiempoReal<Asignacion, Asignacion>("asignaciones_equipo", {
  columnas:
    "id, personal_id, equipo_id, equipo_nombre, fecha_inicio, fecha_fin, asignado_por, recibido_por, condicion_devolucion, observaciones, origen",
});

export const subscribeToEdificios = tablaEnTiempoReal<Edificio, Edificio>("edificios", { columnas: "id, nombre" });
export const subscribeToEspacios = tablaEnTiempoReal<Espacio, Espacio>("espacios", { columnas: "id, edificio_id, nombre" });
export const subscribeToAreas = tablaEnTiempoReal<Area, Area>("areas", { columnas: "id, espacio_id, nombre" });

async function rpcUbicacion<T>(funcion: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(funcion, params);
  throwIfError(error);
  return data as T;
}

export const crearEdificio = (nombre: string) => rpcUbicacion<string>("crear_edificio", { p_nombre: nombre });
export const renombrarEdificio = (id: string, nombre: string) =>
  rpcUbicacion<number>("renombrar_edificio", { p_id: id, p_nombre: nombre });
export const eliminarEdificio = (id: string) => rpcUbicacion<number>("eliminar_edificio", { p_id: id });
export const crearEspacio = (edificioId: string, nombre: string) =>
  rpcUbicacion<string>("crear_espacio", { p_edificio_id: edificioId, p_nombre: nombre });
export const renombrarEspacio = (id: string, nombre: string) =>
  rpcUbicacion<number>("renombrar_espacio", { p_id: id, p_nombre: nombre });
export const eliminarEspacio = (id: string) => rpcUbicacion<number>("eliminar_espacio", { p_id: id });
export const crearArea = (espacioId: string, nombre: string) =>
  rpcUbicacion<string>("crear_area", { p_espacio_id: espacioId, p_nombre: nombre });
export const renombrarArea = (id: string, nombre: string) => rpcUbicacion<number>("renombrar_area", { p_id: id, p_nombre: nombre });
export const eliminarArea = (id: string) => rpcUbicacion<number>("eliminar_area", { p_id: id });

export const asignarUbicacion = (ids: string[], edificio: string | null, espacio: string | null, area: string | null) =>
  rpcUbicacion<number>("asignar_ubicacion", { p_ids: ids, p_edificio: edificio, p_espacio: espacio, p_area: area });

export async function getEquipos(): Promise<Equipo[]> {
  const { data, error } = await supabase.from("equipos").select("*");
  throwIfError(error);
  return ((data ?? []) as EquipoRow[]).map(mapRecord);
}

export async function getHistorial({ start, end }: { start?: Date; end?: Date } = {}): Promise<Historial[]> {
  let request = supabase.from("historial").select("id, fecha, data");

  if (start) request = request.gte("fecha", start.toISOString());
  if (end) request = request.lte("fecha", end.toISOString());

  const { data, error } = await request.order("fecha", { ascending: false });
  throwIfError(error);
  return ((data ?? []) as HistorialRow[]).map(mapRecord);
}

export async function getHistorialEquipo(idEquipo: string): Promise<Historial[]> {
  const { data, error } = await supabase
    .from("historial")
    .select("id, fecha, data")
    .eq("data->>idEquipo", idEquipo)
    .order("fecha", { ascending: false });
  throwIfError(error);
  return ((data ?? []) as HistorialRow[]).map(mapRecord);
}

export async function getMovimientosEquipo(idEquipo: string): Promise<MovimientoEquipo[]> {
  const { data, error } = await supabase
    .from("movimientos_equipo")
    .select("id, equipo_id, equipo_nombre, tipo, antes, despues, detalle, realizado_por_nombre, fecha_evento, fecha_registro, origen")
    .eq("equipo_id", idEquipo)
    .order("fecha_evento", { ascending: false })
    .order("fecha_registro", { ascending: false });
  throwIfError(error);
  return (data ?? []) as MovimientoEquipo[];
}

export async function updateEquipo(id: string, changes: Partial<EquipoData>): Promise<void> {
  const { error } = await supabase.rpc("update_equipo", {
    p_id: id,
    p_changes: changes,
  });
  throwIfError(error);
}

export async function addHistorial(entry: HistorialData): Promise<void> {
  const parsedDate = entry.fecha ? new Date(entry.fecha) : null;
  if (parsedDate && Number.isNaN(parsedDate.getTime())) {
    throw new Error("La fecha del movimiento no es válida.");
  }

  const { error } = await supabase.from("historial").insert({
    data: entry,
    fecha: parsedDate?.toISOString() ?? null,
  });
  throwIfError(error);
}

export async function getProfile(id: string): Promise<Perfil | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select(COLUMNAS_PERFIL)
    .eq("id", id)
    .maybeSingle();
  throwIfError(error);
  return data ? mapProfile(data as PerfilRow) : null;
}

export async function updateProfile(id: string, changes: { nombre?: string; rol?: Rol }): Promise<void> {
  const fields: { nombre?: string; rol?: Rol } = {};
  if (Object.hasOwn(changes, "nombre")) fields.nombre = changes.nombre;
  if (Object.hasOwn(changes, "rol")) fields.rol = changes.rol;

  const { data, error } = await supabase
    .from("profiles")
    .update(fields)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  throwIfError(error);
  if (!data) throw new Error("El perfil no existe o no tienes permiso para editarlo.");
}

export async function notificarPrestamo(action: AccionNotificacion, equipoId?: string): Promise<ResultadoNotificacion> {
  const { data, error } = await supabase.functions.invoke<ResultadoNotificacion>("notificaciones-prestamos", {
    body: { action, equipoId },
  });
  if (error) throw await errorDeFuncion(error);
  if (!data) throw new Error("La función no devolvió respuesta.");
  return data;
}

export async function solicitarRecuperacion(email: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ mensaje: string }>("recuperar-contrasena", {
    body: { email, redirectTo: window.location.origin },
  });
  if (error) throw await errorDeFuncion(error);
  return data?.mensaje ?? "Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.";
}
