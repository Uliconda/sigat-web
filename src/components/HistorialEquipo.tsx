import { useEffect, useMemo, useRef, useState } from "react";
import { getMovimientosEquipo } from "../services/supabaseData";
import type { Equipo, MovimientoEquipo, TipoMovimiento } from "../types";
import { mensajeDeError } from "../utils/errores";
import { describirMovimiento, TIPOS_MOVIMIENTO } from "../utils/movimientos";
import "./HistorialEquipo.css";

const formatoFechaHora = new Intl.DateTimeFormat("es-MX", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const fechaHora = (valor: string) => {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? "—" : formatoFechaHora.format(d);
};
const DIEZ_MINUTOS = 10 * 60 * 1000;

/** Panel lateral con la línea de tiempo de un equipo (solo admins: la tabla está protegida por RLS). */
export function HistorialEquipo({ equipo, onCerrar }: { equipo: Equipo; onCerrar: () => void }) {
  const [movimientos, setMovimientos] = useState<MovimientoEquipo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<TipoMovimiento | null>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);

  // Recarga cuando cambia algo que genera movimientos.
  const huella = [equipo.estado, equipo.edificio, equipo.espacio, equipo.area, equipo.fecha_revision, equipo.personal_id,
    equipo.alumno_nombre, equipo.poseedor_actual].join("|");

  useEffect(() => {
    let vigente = true;
    getMovimientosEquipo(equipo.id)
      .then((datos) => { if (vigente) { setMovimientos(datos); setError(null); } })
      .catch((e) => { if (vigente) setError(mensajeDeError(e)); });
    return () => { vigente = false; };
  }, [equipo.id, huella]);

  const onCerrarRef = useRef(onCerrar);
  useEffect(() => { onCerrarRef.current = onCerrar; });
  useEffect(() => {
    cerrarRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrarRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const conteo = useMemo(() => {
    const porTipo = new Map<TipoMovimiento, number>();
    for (const m of movimientos ?? []) porTipo.set(m.tipo, (porTipo.get(m.tipo) ?? 0) + 1);
    return porTipo;
  }, [movimientos]);

  const visibles = filtro ? (movimientos ?? []).filter((m) => m.tipo === filtro) : movimientos ?? [];

  return (
    <div className="hist-fondo" onClick={onCerrar}>
      <aside
        className="hist-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hist-titulo"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="hist-panel__encabezado">
          <div>
            <h2 id="hist-titulo">Historial del equipo</h2>
            <p className="hist-sub">{equipo.nombre || "Sin nombre"} · {equipo.id}</p>
          </div>
          <button ref={cerrarRef} type="button" className="hist-cerrar" onClick={onCerrar} aria-label="Cerrar historial">✕</button>
        </header>

        <div className="hist-filtros" role="group" aria-label="Filtrar por tipo de movimiento">
          <button type="button" className="hist-chip" aria-pressed={filtro === null} onClick={() => setFiltro(null)}>
            Todos {movimientos && `(${movimientos.length})`}
          </button>
          {TIPOS_MOVIMIENTO.map(({ tipo, etiqueta, icono }) => (
            <button
              key={tipo}
              type="button"
              className="hist-chip"
              aria-pressed={filtro === tipo}
              onClick={() => setFiltro(filtro === tipo ? null : tipo)}
              disabled={!conteo.get(tipo)}
            >
              {icono} {etiqueta} {conteo.get(tipo) ? `(${conteo.get(tipo)})` : ""}
            </button>
          ))}
        </div>

        <section className="hist-cuerpo" aria-live="polite">
          {error ? (
            <p className="hist-vacio">No se pudo cargar el historial: {error}</p>
          ) : movimientos === null ? (
            <p className="hist-vacio">Cargando…</p>
          ) : visibles.length === 0 ? (
            <p className="hist-vacio">
              {filtro ? "No hay movimientos de este tipo." : "Este equipo aún no tiene movimientos registrados."}
            </p>
          ) : (
            <ol className="hist-linea">
              {visibles.map((m) => {
                const d = describirMovimiento(m);
                const desfase = new Date(m.fecha_registro).getTime() - new Date(m.fecha_evento).getTime();
                return (
                  <li key={m.id} className={`hist-item hist-item--${m.tipo}`}>
                    <span className="hist-item__icono" aria-hidden="true">{d.icono}</span>
                    <div className="hist-item__cabecera">
                      <b>{d.titulo}</b>
                      <time dateTime={m.fecha_evento}>{fechaHora(m.fecha_evento)}</time>
                    </div>
                    {d.lineas.map((linea) => <p key={linea} className="hist-item__linea">{linea}</p>)}
                    {d.nota && <p className="hist-item__nota">{d.nota}</p>}
                    <div className="hist-item__pie">
                      Por {m.realizado_por_nombre || "—"}
                      {m.origen === "heredado" && <span className="hist-etiqueta" title="Registrado por la app antes de la trazabilidad automática; puede estar incompleto.">heredado</span>}
                      {m.origen === "sistema" && desfase > DIEZ_MINUTOS && (
                        <span className="hist-etiqueta" title="La operación se hizo sin conexión y se sincronizó después.">
                          sincronizado {fechaHora(m.fecha_registro)}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </aside>
    </div>
  );
}
