import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { ESTADOS } from "../constants/estados";
import { addHistorial, subscribeToPersonal, updateEquipo } from "../services/supabaseData";
import type { Equipo, EquipoData, Personal } from "../types";
import { mensajeDeError } from "../utils/errores";
import { agruparPorDepartamento, estaActivo } from "../utils/personal";
import { correoDe, errorIdentificador, usuarioDocente, type TipoPrestatario } from "../utils/prestatario";
import { ModalReporte } from "./ModalReporte";

const TIPOS: { valor: TipoPrestatario; etiqueta: string }[] = [
  { valor: "alumno", etiqueta: "🎓 Alumno" },
  { valor: "docente", etiqueta: "👩‍🏫 Docente" },
];

export function DialogoPrestamo({ equipo, usuario, onCerrar }: { equipo: Equipo; usuario: string; onCerrar: () => void }) {
  // Los equipos de ADMINISTRATIVOS se asignan a una persona del catálogo de personal, igual que en la app.
  const administrativo = equipo.categoria?.trim().toUpperCase() === "ADMINISTRATIVOS";
  const [tipo, setTipo] = useState<TipoPrestatario | null>(null);
  const [nombre, setNombre] = useState("");
  const [apellidos, setApellidos] = useState("");
  const [matricula, setMatricula] = useState("");
  const [usuarioEditado, setUsuarioEditado] = useState<string | null>(null);
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [personalId, setPersonalId] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!administrativo) return;
    return subscribeToPersonal(setPersonal, (error) => console.error("Error al cargar el personal:", error));
  }, [administrativo]);

  const activos = personal.filter((p) => estaActivo(p));
  const persona = activos.find((p) => p.id === personalId);
  const identificador = tipo === "docente" ? (usuarioEditado ?? usuarioDocente(nombre, apellidos)) : matricula;
  const nombreCompleto = (tipo === "docente" ? `${nombre.trim()} ${apellidos.trim()}` : nombre).trim();
  const datosCompletos = Boolean(nombre.trim()) && (tipo !== "docente" || Boolean(apellidos.trim()));
  const error = tipo ? errorIdentificador(tipo, identificador) : null;
  const listo = administrativo ? Boolean(persona) : Boolean(tipo) && datosCompletos && !error;

  const elegirTipo = (valor: TipoPrestatario) => {
    if (valor === tipo) return;
    setTipo(valor);
    setNombre("");
    setApellidos("");
    setMatricula("");
    setUsuarioEditado(null);
  };

  const guardar = async () => {
    if (!listo || guardando) return;
    const poseedor: Partial<EquipoData> = persona
      ? {
          personal_id: persona.id,
          alumno_nombre: persona.nombre,
          alumno_matricula: "",
          poseedor_actual: persona.departamento ? `${persona.nombre} (${persona.departamento})` : persona.nombre,
        }
      : {
          personal_id: null,
          alumno_nombre: nombreCompleto,
          alumno_matricula: identificador,
          poseedor_actual: `${nombreCompleto} (${identificador})`,
        };
    setGuardando(true);
    try {
      await updateEquipo(equipo.id, {
        estado: ESTADOS.PRESTADO,
        usuarioActual: usuario,
        fecha_prestamo: new Date().toISOString(),
        ...poseedor,
      });
      await addHistorial({
        idEquipo: equipo.id,
        nombreEquipo: equipo.nombre,
        accion: "PRÉSTAMO",
        fecha: new Date(),
        admin: usuario,
        observaciones: `${persona ? "Asignado a personal administrativo" : "Prestado a"}: ${poseedor.poseedor_actual} - Vía Web`,
      });
      onCerrar();
      void Swal.fire({
        title: "¡Préstamo registrado!",
        text: `${equipo.nombre ?? equipo.id} queda a nombre de ${poseedor.poseedor_actual}.`,
        icon: "success",
        timer: 2500,
        showConfirmButton: false,
      });
    } catch (e) {
      console.error("Error al registrar el préstamo:", e);
      void Swal.fire("No se guardó el movimiento", mensajeDeError(e), "error");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <ModalReporte
      titulo={administrativo ? "Asignar equipo" : "Prestar equipo"}
      descripcion={`${equipo.nombre ?? "Sin nombre"} · ${equipo.id}`}
      textoGenerar={administrativo ? "Asignar" : "Prestar"}
      textoGenerando="Guardando..."
      generando={guardando}
      puedeGenerar={listo}
      onGenerar={guardar}
      onCerrar={onCerrar}
    >
      {administrativo ? (
        <div className="dialogo-ubicacion">
          <label>
            ¿Quién del personal administrativo lo recibe?
            <select value={personalId} onChange={(e) => setPersonalId(e.target.value)}>
              <option value="">— Elige una persona —</option>
              {agruparPorDepartamento(activos).map((grupo) => (
                <optgroup key={grupo.departamento} label={grupo.departamento}>
                  {grupo.personas.map((p) => (
                    <option key={p.id} value={p.id}>{p.nombre}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p className="reporte-tenue">Si no aparece, dalo de alta en la sección Personal.</p>
        </div>
      ) : (
        <form
          className="dialogo-ubicacion"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          <div className="dialogo-prestamo__tipos" role="group" aria-label="¿Quién recibe el equipo?">
            <span>¿Quién recibe el equipo?</span>
            {TIPOS.map((t) => (
              <button
                key={t.valor}
                type="button"
                className={`chip${tipo === t.valor ? " chip--activo" : ""}`}
                aria-pressed={tipo === t.valor}
                onClick={() => elegirTipo(t.valor)}
              >
                {t.etiqueta}
              </button>
            ))}
          </div>

          {tipo === "alumno" && (
            <>
              <label>
                Nombre completo
                <input type="text" autoComplete="off" placeholder="Ej. Juan Pérez" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </label>
              <label>
                Matrícula
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Ej. 2314209"
                  value={matricula}
                  onChange={(e) => setMatricula(e.target.value.replace(/\D/g, ""))}
                />
              </label>
            </>
          )}

          {tipo === "docente" && (
            <>
              <label>
                Nombre(s)
                <input type="text" autoComplete="off" placeholder="Ej. Juan Carlos" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </label>
              <label>
                Apellidos
                <input type="text" autoComplete="off" placeholder="Ej. Pérez López" value={apellidos} onChange={(e) => setApellidos(e.target.value)} />
              </label>
              <label>
                Usuario de correo
                <input
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="d.nombre.apellido"
                  value={identificador}
                  onChange={(e) => setUsuarioEditado(e.target.value.trim().toLowerCase())}
                />
              </label>
            </>
          )}

          {tipo && identificador && (
            <p className="reporte-tenue" role="status">{error ?? `Los avisos llegarán a ${correoDe(identificador)}`}</p>
          )}
          <button type="submit" hidden disabled={!listo || guardando} />
        </form>
      )}
    </ModalReporte>
  );
}
