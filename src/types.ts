export type Rol = "usuario" | "admin" | "superadmin";

export interface Perfil {
  id: string;
  firebase_uid: string | null;
  nombre: string;
  email: string;
  rol: Rol;
  must_change_password: boolean;
  createdAt: string;
}

export interface PerfilRow {
  id: string;
  firebase_uid: string | null;
  nombre: string;
  email: string;
  rol: Rol;
  must_change_password: boolean;
  created_at: string;
}

export interface EquipoData {
  nombre?: string;
  marca?: string;
  no_serie?: string;
  categoria?: string;
  subcategoria?: string;
  subSubcategoria?: string;
  edificio?: string | null;
  espacio?: string | null;
  area?: string | null;
  estado?: string;
  condicion_fisica?: string;
  usuarioActual?: string;
  alumno_nombre?: string;
  alumno_matricula?: string;
  matricula?: string;
  poseedor_actual?: string;
  personal_id?: string | null;
  fecha_prestamo?: string;
  fecha_revision?: string;
  observacion_revision?: string;
  lastCheck?: string;
  alerta_enviada?: boolean;
  id_qr?: string;
  fecha_ingreso?: string;
  fecha_registro?: string;
  personal_registro?: string;
  isTemplate?: boolean;
  [campo: string]: unknown;
}

export interface Equipo extends EquipoData {
  id: string;
}

export interface EquipoRow {
  id: string;
  data: EquipoData;
}

export interface HistorialData {
  idEquipo?: string;
  nombreEquipo?: string;
  accion?: string;
  fecha?: string | Date | null;
  admin?: string;
  observaciones?: string;
  tipo?: string;
  carpeta?: string;
  equiposAfectados?: number;
  [campo: string]: unknown;
}

export interface Historial extends HistorialData {
  id: string;
}

export interface HistorialRow {
  id: string;
  fecha: string | null;
  data: HistorialData;
}

export interface ResultadoNotificacion {
  correo: string;
}

export type AccionNotificacion = "marcar-falta" | "reenviar-correo" | "revisar-vencidos";

export type Conducta = "Excelente" | "Buena" | "Regular" | "Mala";

export interface Personal {
  id: string;
  nombre: string;
  departamento: string | null;
  fecha_ingreso: string | null;
  fecha_termino: string | null;
  conducta: Conducta | null;
  conducta_notas: string | null;
}

export interface Asignacion {
  id: string;
  personal_id: string;
  equipo_id: string;
  equipo_nombre: string | null;
  fecha_inicio: string;
  fecha_fin: string | null;
  asignado_por: string | null;
  recibido_por: string | null;
  condicion_devolucion: string | null;
  observaciones: string | null;
  origen: string;
}

export interface Edificio {
  id: string;
  nombre: string;
}

export interface Espacio {
  id: string;
  edificio_id: string;
  nombre: string;
}

export interface Area {
  id: string;
  espacio_id: string;
  nombre: string;
}

export type TipoMovimiento = "prestamo" | "devolucion" | "estado" | "ubicacion" | "mantenimiento";

export interface MovimientoEquipo {
  id: string;
  equipo_id: string;
  equipo_nombre: string | null;
  tipo: TipoMovimiento;
  antes: Record<string, string | null> | null;
  despues: Record<string, string | null> | null;
  detalle: string | null;
  realizado_por_nombre: string | null;
  fecha_evento: string;
  fecha_registro: string;
  origen: "sistema" | "heredado";
}
