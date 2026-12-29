import { useEffect, useRef, useState } from "react";
import { ESTADOS, esEstado } from "../constants/estados";
import { getMovimientosEquipo, subscribeToAsignaciones, subscribeToPersonal } from "../services/supabaseData";
import type { Asignacion, Equipo, MovimientoEquipo, Personal } from "../types";
import { claseEstado, datosDelEquipo, haceCuanto, tenenciaActual, ultimaDevolucion } from "../utils/fichaEquipo";
import { describirMovimiento } from "../utils/movimientos";
import { HORAS_VENCIMIENTO } from "../utils/ubicacion";
import "./HistorialEquipo.css";
import "./FichaEquipo.css";

const formatoFecha = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short", year: "numeric" });
const formatoFechaHora = new Intl.DateTimeFormat("es-MX", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const fechaHora = (fecha: Date | null) => (fecha ? formatoFechaHora.format(fecha) : "—");
const MOVIMIENTOS_VISIBLES = 3;

interface FichaEquipoProps {
  equipo: Equipo;
  onCerrar: () => void;
  onHistorial: () => void;
  onQR: () => void;
  /** Prestar si está disponible; registrar la devolución si alguien lo tiene. */
  onEstado: () => void;
}

/** Panel lateral con los datos del equipo y quién lo tiene en este momento. */
export function FichaEquipo({ equipo, onCerrar, onHistorial, onQR, onEstado }: FichaEquipoProps) {
  const [movimientos, setMovimientos] = useState<MovimientoEquipo[] | null>(null);
  const [errorMovimientos, setErrorMovimientos] = useState(false);
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [asignaciones, setAsignaciones] = useState<Asignacion[]>([]);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const asignado = Boolean(equipo.personal_id);

  // Recarga cuando cambia algo que genera movimientos (préstamo, devolución, estado, ubicación).
  const huella = [equipo.estado, equipo.edificio, equipo.espacio, equipo.area, equipo.fecha_revision, equipo.personal_id,
    equipo.alumno_nombre, equipo.poseedor_actual].join("|");

  useEffect(() => {
    let vigente = true;
    getMovimientosEquipo(equipo.id)
      .then((datos) => { if (vigente) { setMovimientos(datos); setErrorMovimientos(false); } })
      .catch((e) => {
        console.error("Error al cargar los movimientos del equipo:", e);
        if (vigente) setErrorMovimientos(true);
      });
    return () => { vigente = false; };
  }, [equipo.id, huella]);

  useEffect(() => {
    if (!asignado) return undefined;
    const alFallar = (origen: string) => (e: unknown) => console.error(`Error al cargar ${origen}:`, e);
    const cerrar = [
      subscribeToPersonal(setPersonal, alFallar("el personal")),
      subscribeToAsignaciones(setAsignaciones, alFallar("las asignaciones")),
    ];
    return () => cerrar.forEach((fn) => fn());
  }, [asignado]);

  const onCerrarRef = useRef(onCerrar);
  useEffect(() => { onCerrarRef.current = onCerrar; });
  useEffect(() => {
    cerrarRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Si hay una ventana encima (préstamo, QR, confirmación), Escape la cierra a ella y no a la ficha.
      if (e.key === "Escape" && !document.querySelector(".reporte-modal-fondo, .swal2-container")) onCerrarRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const tenencia = tenenciaActual(equipo, { personal, asignaciones, movimientos });
  const devolucion = tenencia.tipo === "ninguna" ? ultimaDevolucion(movimientos) : null;
  const datos = datosDelEquipo(equipo, (fecha) => formatoFecha.format(fecha));
  const fueraDeServicio = esEstado(equipo.estado, ESTADOS.FUERA_DE_SERVICIO);
  const disponible = esEstado(equipo.estado, ESTADOS.DISPONIBLE);
  const recientes = (movimientos ?? []).slice(0, MOVIMIENTOS_VISIBLES);

  return (
    <div className="hist-fondo" onClick={onCerrar}>
      <aside className="hist-panel ficha" role="dialog" aria-modal="true" aria-labelledby="ficha-titulo" onClick={(e) => e.stopPropagation()}>
        <header className="hist-panel__encabezado">
          <div>
            <p className="ficha__id">{equipo.id}</p>
            <h2 id="ficha-titulo">{equipo.nombre || "Sin nombre"}</h2>
            <span className={`etiqueta inventario-estado--${claseEstado(equipo.estado)}`}>{equipo.estado || "Sin estado"}</span>
          </div>
          <button ref={cerrarRef} type="button" className="hist-cerrar" onClick={onCerrar} aria-label="Cerrar ficha del equipo">✕</button>
        </header>

        <div className="ficha__cuerpo">
          <section className={`ficha__tenencia ficha__tenencia--${tenencia.tipo}`} aria-labelledby="ficha-tenencia">
            {tenencia.tipo === "ninguna" ? (
              <>
                <h3 id="ficha-tenencia">¿Quién lo tiene?</h3>
                <p className="ficha__nadie">
                  {fueraDeServicio ? "Nadie: el equipo está fuera de servicio." : disponible ? "Nadie: está disponible para prestarse." : "Nadie lo tiene registrado."}
                </p>
                {devolucion && (
                  <p className="ficha__nota">
                    Lo tuvo por última vez <b>{devolucion.quien ?? "alguien sin registrar"}</b>; se devolvió el {fechaHora(devolucion.fecha)}
                    {devolucion.recibio && <> y lo recibió <b>{devolucion.recibio}</b></>}.
                  </p>
                )}
              </>
            ) : (
              <>
                <h3 id="ficha-tenencia">{tenencia.tipo === "asignacion" ? "Asignado a" : "Prestado a"}</h3>
                <p className="ficha__quien">{tenencia.quien ?? "Sin nombre registrado"}</p>
                <dl className="ficha__datos">
                  {tenencia.etiquetaDetalle && (
                    <div>
                      <dt>{tenencia.etiquetaDetalle}</dt>
                      <dd>{tenencia.detalle}</dd>
                    </div>
                  )}
                  {tenencia.tipo === "asignacion" && !tenencia.etiquetaDetalle && (
                    <div>
                      <dt>Tipo</dt>
                      <dd>Personal administrativo</dd>
                    </div>
                  )}
                  <div>
                    <dt>Desde</dt>
                    <dd>
                      {fechaHora(tenencia.desde)}
                      {tenencia.desde && <span className="ficha__tenue"> · {haceCuanto(tenencia.desde)}</span>}
                      {tenencia.vencido && <span className="etiqueta inventario-estado--falta ficha__vencido">Vencido (+{HORAS_VENCIMIENTO} h)</span>}
                    </dd>
                  </div>
                  <div>
                    <dt>{tenencia.tipo === "asignacion" ? "Lo asignó" : "Lo prestó"}</dt>
                    <dd>
                      {tenencia.registradoPor ?? "Sin registrar"}
                      {tenencia.fuenteRegistro === "ultimo-cambio" && (
                        <span className="ficha__tenue" title="No hay un movimiento de préstamo registrado; es quien modificó el equipo por última vez.">
                          {" "}(según el último cambio)
                        </span>
                      )}
                    </dd>
                  </div>
                  {tenencia.tipo === "prestamo" && (
                    <div>
                      <dt>Responsiva</dt>
                      <dd>{tenencia.responsiva ? `✅ Aceptada el ${fechaHora(tenencia.responsiva)}` : <span className="ficha__tenue">Sin responsiva registrada</span>}</dd>
                    </div>
                  )}
                </dl>
              </>
            )}
          </section>

          <section aria-labelledby="ficha-datos">
            <h3 id="ficha-datos" className="ficha__titulo">Datos del equipo</h3>
            {datos.length === 0 ? (
              <p className="ficha__tenue">No hay más datos registrados.</p>
            ) : (
              <dl className="ficha__datos">
                {datos.map((d) => (
                  <div key={d.etiqueta}>
                    <dt>{d.etiqueta}</dt>
                    <dd>{d.valor}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          <section aria-labelledby="ficha-movimientos">
            <h3 id="ficha-movimientos" className="ficha__titulo">Últimos movimientos</h3>
            {errorMovimientos ? (
              <p className="ficha__tenue">No se pudieron cargar los movimientos.</p>
            ) : movimientos === null ? (
              <p className="ficha__tenue">Cargando…</p>
            ) : recientes.length === 0 ? (
              <p className="ficha__tenue">Aún no tiene movimientos registrados.</p>
            ) : (
              <ul className="ficha__movimientos">
                {recientes.map((m) => {
                  const d = describirMovimiento(m);
                  return (
                    <li key={m.id}>
                      <span aria-hidden="true">{d.icono}</span>
                      <div>
                        <b>{d.titulo}</b>
                        {d.lineas[0] && <span className="ficha__linea">{d.lineas[0]}</span>}
                        <span className="ficha__tenue">{fechaHora(new Date(m.fecha_evento))} · por {m.realizado_por_nombre || "—"}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <button type="button" className="ficha__enlace" onClick={onHistorial}>Ver historial completo →</button>
          </section>
        </div>

        <footer className="ficha__acciones">
          {!fueraDeServicio && (
            <button type="button" className="btn btn--primario" onClick={onEstado}>
              {disponible ? (equipo.categoria?.trim().toUpperCase() === "ADMINISTRATIVOS" ? "📤 Asignar" : "📤 Prestar") : "📥 Registrar devolución"}
            </button>
          )}
          <button type="button" className="btn btn--secundario" onClick={onQR}>QR</button>
          <button type="button" className="btn btn--secundario" onClick={onHistorial}>🕓 Historial</button>
        </footer>
      </aside>
    </div>
  );
}
