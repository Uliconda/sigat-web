import { Fragment, useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import Swal from "sweetalert2";
import { DialogoPrestamo } from "../components/DialogoPrestamo";
import { DialogoUbicacion } from "../components/DialogoUbicacion";
import { FichaEquipo } from "../components/FichaEquipo";
import { HistorialEquipo } from "../components/HistorialEquipo";
import { PanelEdificios } from "../components/PanelEdificios";
import Sidebar from "../components/Sidebar";
import { ESTADOS, esEstado } from "../constants/estados";
import { useAuth } from "../context/useAuth";
import {
  addHistorial,
  subscribeToAreas,
  subscribeToEdificios,
  subscribeToEquipos,
  subscribeToEspacios,
  updateEquipo,
} from "../services/supabaseData";
import type { Area, Edificio, Equipo, Espacio } from "../types";
import { fechaIngresoDe, formatearFechaCorta, hoyISO } from "../utils/fechaIngreso";
import { agruparPorNombre, limpiarNombre, type GrupoNombre } from "../utils/agruparNombres";
import { areasInventario, categoriaDe, subcategoriaDe } from "../utils/areasInventario";
import { mensajeDeError } from "../utils/errores";
import { claseEstado } from "../utils/fichaEquipo";
import { escapeHtml } from "../utils/html";
import { areaDe, describirUbicacion, edificioDe, espacioDe } from "../utils/ubicacion";
import "../components/PanelEdificios.css";
import "./Inventory.css";

type Vista = "todos" | "edificio" | "categoria";
const VISTAS: { clave: Vista; texto: string }[] = [
  { clave: "todos", texto: "Todos" },
  { clave: "edificio", texto: "Por edificio" },
  { clave: "categoria", texto: "Por categoría" },
];

// Al dejar de estar prestado, el equipo no debe conservar los datos de quien lo tenía.
const SIN_POSEEDOR = { alumno_nombre: "", alumno_matricula: "", poseedor_actual: "", personal_id: null };

const esPlantilla = (e: Equipo) => Boolean(e.isTemplate) || e.nombre === "Plantilla Sistema";
const normalizar = (texto: unknown) => String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Inventory() {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [edificios, setEdificios] = useState<Edificio[]>([]);
  const [espacios, setEspacios] = useState<Espacio[]>([]);
  const [areasCatalogo, setAreasCatalogo] = useState<Area[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [params, setParams] = useSearchParams();
  const vista: Vista = VISTAS.some((v) => v.clave === params.get("vista")) ? (params.get("vista") as Vista) : "todos";
  const [edificio, setEdificio] = useState<string | null>(null);
  const [espacio, setEspacio] = useState<string | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [subcategoria, setSubcategoria] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [asignando, setAsignando] = useState(false);
  const [historialId, setHistorialId] = useState<string | null>(null);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [prestandoId, setPrestandoId] = useState<string | null>(null);
  const [agrupar, setAgrupar] = useState(true);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

  const { userData } = useAuth();

  useEffect(() => {
    const alFallar = (origen: string) => (error: unknown) => console.error(`Error al cargar ${origen} desde Supabase:`, error);
    const cerrar = [
      subscribeToEquipos(setEquipos, alFallar("equipos")),
      subscribeToEdificios(setEdificios, alFallar("edificios")),
      subscribeToEspacios(setEspacios, alFallar("espacios")),
      subscribeToAreas(setAreasCatalogo, alFallar("áreas")),
    ];
    return () => cerrar.forEach((fn) => fn());
  }, []);

  const cambiarVista = (clave: Vista) => {
    setParams(clave === "todos" ? {} : { vista: clave }, { replace: true });
    setEdificio(null);
    setEspacio(null);
    setArea(null);
    setCategoria(null);
    setSubcategoria(null);
  };

  const reales = useMemo(() => equipos.filter((e) => !esPlantilla(e)), [equipos]);
  const areas = useMemo(() => areasInventario(reales), [reales]);
  const subcategorias = areas.find((a) => a.categoria === categoria)?.subcategorias ?? [];

  const busqueda = normalizar(searchTerm.trim());
  const filteredEquipos = reales
    .filter((item) => {
      if (vista === "edificio" && edificio && edificioDe(item) !== edificio) return false;
      if (vista === "edificio" && edificio && espacio && espacioDe(item) !== espacio) return false;
      if (vista === "edificio" && edificio && espacio && area && areaDe(item) !== area) return false;
      if (vista === "categoria" && categoria && categoriaDe(item) !== categoria) return false;
      if (vista === "categoria" && categoria && subcategoria && subcategoriaDe(item) !== subcategoria) return false;
      if (!busqueda) return true;
      return [item.nombre, item.id, describirUbicacion(item)].some((campo) => normalizar(campo).includes(busqueda));
    })
    .sort((a, b) => (a.id || "").localeCompare(b.id || "", "es", { numeric: true, sensitivity: "base" }));

  const grupos = useMemo(() => agruparPorNombre(filteredEquipos), [filteredEquipos]);
  const alternarGrupo = (clave: string) =>
    setAbiertos((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(clave)) siguiente.delete(clave);
      else siguiente.add(clave);
      return siguiente;
    });
  const marcarGrupo = (grupo: GrupoNombre<Equipo>, marcar: boolean) =>
    setSeleccion((prev) => {
      const siguiente = new Set(prev);
      grupo.equipos.forEach((e) => (marcar ? siguiente.add(e.id) : siguiente.delete(e.id)));
      return siguiente;
    });

  const renombrar = async (lista: Equipo[], sugerido: string, variantes: string[] = []) => {
    const { value, isConfirmed } = await Swal.fire({
      title: lista.length === 1 ? "Cambiar nombre" : "Unificar nombre",
      html:
        lista.length === 1
          ? `Equipo <b>${escapeHtml(lista[0].id)}</b>`
          : `Se aplicará a <b>${lista.length}</b> equipos.` +
            (variantes.length > 1
              ? `<br/><small>Nombres actuales: ${variantes.map((v) => `"${escapeHtml(v)}"`).join(", ")}</small>`
              : ""),
      input: "text",
      inputValue: sugerido,
      showCancelButton: true,
      confirmButtonColor: "#FF6F00",
      confirmButtonText: "Guardar",
      cancelButtonText: "Cancelar",
      inputValidator: (v) => (!limpiarNombre(v) ? "Escribe un nombre." : undefined),
    });
    if (!isConfirmed) return;
    const nuevo = limpiarNombre(value);
    const cambiar = lista.filter((e) => e.nombre !== nuevo);
    if (cambiar.length === 0) return;

    Swal.fire({ title: "Guardando...", allowOutsideClick: false, didOpen: () => Swal.showLoading() });
    let fallidos = 0;
    for (const equipo of cambiar) {
      try {
        await updateEquipo(equipo.id, { nombre: nuevo });
        await addHistorial({
          idEquipo: equipo.id,
          nombreEquipo: nuevo,
          accion: "CAMBIO DE NOMBRE",
          fecha: new Date(),
          admin: userData?.nombre || "Usuario Web",
          observaciones: `De "${equipo.nombre ?? ""}" a "${nuevo}"`,
        });
      } catch (error) {
        fallidos++;
        console.error(`Error al renombrar ${equipo.id}:`, error);
      }
    }
    if (fallidos === 0) {
      Swal.fire({ title: "Nombre actualizado", icon: "success", timer: 1800, showConfirmButton: false });
    } else {
      Swal.fire("Cambio incompleto", `No se pudo renombrar ${fallidos} de ${cambiar.length} equipos.`, "error");
    }
  };

  const cambiarFechaIngreso = async (equipo: Equipo) => {
    const actual = fechaIngresoDe(equipo);
    const { value, isConfirmed } = await Swal.fire({
      title: "Fecha de ingreso",
      html: `<b>${escapeHtml(equipo.nombre ?? "")}</b><br/><small>ID: ${escapeHtml(equipo.id)}</small>`,
      input: "date",
      inputValue: actual ?? "",
      inputAttributes: { max: hoyISO() },
      showCancelButton: true,
      confirmButtonColor: "#FF6F00",
      confirmButtonText: "Guardar",
      cancelButtonText: "Cancelar",
      inputValidator: (v) => (!v ? "Elige una fecha." : v > hoyISO() ? "La fecha no puede ser posterior a hoy." : undefined),
    });
    if (!isConfirmed || !value || value === equipo.fecha_ingreso) return;
    try {
      await updateEquipo(equipo.id, { fecha_ingreso: value });
      await addHistorial({
        idEquipo: equipo.id,
        nombreEquipo: equipo.nombre,
        accion: "CAMBIO DE FECHA DE INGRESO",
        fecha: new Date(),
        admin: userData?.nombre || "Usuario Web",
        observaciones: `De ${formatearFechaCorta(actual) || "sin fecha"} a ${formatearFechaCorta(value)}`,
      });
      Swal.fire({ title: "Fecha actualizada", icon: "success", timer: 1600, showConfirmButton: false });
    } catch (error) {
      console.error("Error al cambiar la fecha de ingreso:", error);
      Swal.fire("No se guardó la fecha", mensajeDeError(error), "error");
    }
  };

  const todosMarcados = filteredEquipos.length > 0 && filteredEquipos.every((e) => seleccion.has(e.id));
  const alternarTodos = () =>
    setSeleccion((prev) => {
      const siguiente = new Set(prev);
      filteredEquipos.forEach((e) => (todosMarcados ? siguiente.delete(e.id) : siguiente.add(e.id)));
      return siguiente;
    });
  const alternar = (id: string) =>
    setSeleccion((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });

  const prestando = equipos.find((e) => e.id === prestandoId);

  const handleToggleStatus = async (equipo: Equipo) => {
    if (esEstado(equipo.estado, ESTADOS.DISPONIBLE)) {
      setPrestandoId(equipo.id);
      return;
    }

    const poseedor = equipo.poseedor_actual || equipo.alumno_nombre;
    const result = await Swal.fire({
      title: '¿Registrar devolución?',
      text: `El equipo "${equipo.nombre}" pasará a estar ${ESTADOS.DISPONIBLE}.${poseedor ? ` Lo tiene: ${poseedor}.` : ""}`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#28a745', 
      cancelButtonColor: '#d33',     
      confirmButtonText: 'Sí, devolver',
      cancelButtonText: 'Cancelar'
    });

    if (!result.isConfirmed) return; 

    try {
      await updateEquipo(equipo.id, {
        estado: ESTADOS.DISPONIBLE,
        usuarioActual: userData?.nombre || "Usuario Web", 
        ...SIN_POSEEDOR,
      });

      await addHistorial({
        idEquipo: equipo.id,
        nombreEquipo: equipo.nombre,
        accion: "DEVOLUCIÓN",
        fecha: new Date(),
        admin: userData?.nombre || "Usuario Desconocido",
        observaciones: `${poseedor ? `Devuelto por: ${poseedor}` : "Devolución"} - Vía Web`,
      });

      Swal.fire({ title: '¡Actualizado!', text: `El equipo ahora está ${ESTADOS.DISPONIBLE}.`, icon: 'success', timer: 2000, showConfirmButton: false });
    } catch (error) {
      console.error("Error al actualizar:", error);
      Swal.fire('No se guardó el movimiento', mensajeDeError(error), 'error');
    }
  };

  const handleDiscardEquipment = async (equipo: Equipo) => {
    const { value: motivo, isConfirmed } = await Swal.fire({
      title: 'Dar de Baja Equipo',
      text: `¿Por qué vas a dar de baja el equipo "${equipo.nombre}"?`,
      input: 'text',
      inputPlaceholder: 'Ej. Pantalla rota, se quemó, extraviado...',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#6c757d',
      confirmButtonText: 'Sí, dar de baja',
      cancelButtonText: 'Cancelar',
      inputValidator: (value) => {
        if (!value) return '¡Necesitas escribir un motivo para el historial!';
      }
    });

    if (!isConfirmed) return;

    try {
      await updateEquipo(equipo.id, {
        estado: ESTADOS.FUERA_DE_SERVICIO,
        usuarioActual: userData?.nombre || "Usuario Web", 
        ...SIN_POSEEDOR,
      });

      await addHistorial({
        idEquipo: equipo.id,
        nombreEquipo: equipo.nombre,
        accion: "BAJA",
        fecha: new Date(),
        admin: userData?.nombre || "Usuario Web",
        observaciones: `Baja del sistema. Motivo: ${motivo}`,
      });

      Swal.fire({ title: '¡Equipo Dado de Baja!', icon: 'success', timer: 2000, showConfirmButton: false });
    } catch (error) {
      console.error("Error al dar de baja:", error);
      Swal.fire('No se pudo dar de baja', mensajeDeError(error), 'error');
    }
  };

  const handleRestoreEquipment = async (equipo: Equipo) => {
    const { value: motivo, isConfirmed } = await Swal.fire({
      title: 'Reactivar Equipo',
      text: `¿Por qué se vuelve a activar el equipo "${equipo.nombre}"?`,
      input: 'text',
      inputPlaceholder: 'Ej. Se reparó, se cambió la pieza...',
      icon: 'info',
      showCancelButton: true,
      confirmButtonColor: '#28a745',
      cancelButtonColor: '#6c757d',
      confirmButtonText: 'Sí, reactivar',
      cancelButtonText: 'Cancelar',
      inputValidator: (value) => {
        if (!value) return '¡Necesitas escribir cómo o por qué se reparó!';
      }
    });

    if (!isConfirmed) return;

    try {
      await updateEquipo(equipo.id, {
        estado: ESTADOS.DISPONIBLE,
        usuarioActual: userData?.nombre || "Usuario Web", 
        ...SIN_POSEEDOR,
      }); 
      
      await addHistorial({
        idEquipo: equipo.id,
        nombreEquipo: equipo.nombre,
        accion: "REACTIVACIÓN",
        fecha: new Date(),
        admin: userData?.nombre || "Usuario Web",
        observaciones: `Equipo reactivado tras reparación. Motivo/Detalle: ${motivo}`,
      });

      Swal.fire({ title: '¡Equipo Reactivado!', text: 'El equipo ahora está Disponible nuevamente.', icon: 'success', timer: 2000, showConfirmButton: false });
    } catch (error) {
      console.error("Error al reactivar:", error);
      Swal.fire('No se pudo reactivar', mensajeDeError(error), 'error');
    }
  };

  const handleGenerateQR = async (equipo: Equipo) => {
    let qrUrl;
    try {
      qrUrl = await QRCode.toDataURL(String(equipo.id), { width: 500, margin: 2 });
    } catch (error) {
      console.error("Error al generar el QR:", error);
      Swal.fire("Error", "No se pudo generar el código QR de este equipo.", "error");
      return;
    }
    const nombreSeguro = escapeHtml(equipo.nombre);
    const idSeguro = escapeHtml(equipo.id);

    const result = await Swal.fire({
      title: `QR del Equipo`,
      html: `<b>${nombreSeguro}</b><br/><small>ID: ${idSeguro}</small>`,
      imageUrl: qrUrl,
      imageWidth: 200,
      imageHeight: 200,
      imageAlt: `Código QR de ${equipo.id}`,
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonColor: '#FF6F00',
      denyButtonColor: '#28a745', 
      cancelButtonColor: '#17a2b8', 
      confirmButtonText: 'Cerrar',
      denyButtonText: '📥 Descargar',
      cancelButtonText: '🖨️ Imprimir',
      footer: '<span style="color: gray; font-size: 13px;">Puedes escanear este código desde la App Móvil</span>'
    });

    if (result.isDenied) {
      const link = document.createElement('a');
      link.href = qrUrl;
      link.download = `QR_${equipo.id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    else if (result.dismiss === Swal.DismissReason.cancel) {
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        Swal.fire("Ventana bloqueada", "Permite las ventanas emergentes de este sitio para imprimir el QR.", "warning");
        return;
      }
      printWindow.document.write(`
        <html lang="es">
          <head>
            <title>Imprimir QR - ${nombreSeguro}</title>
            <style>
              body { text-align: center; font-family: Arial, sans-serif; margin-top: 50px; }
              img { margin-top: 20px; }
              @media print { @page { margin: 0; } body { margin: 1.6cm; } }
            </style>
          </head>
          <body>
            <h2>${nombreSeguro}</h2>
            <p><strong>ID:</strong> ${idSeguro}</p>
            <img src="${qrUrl}" width="250" height="250" alt="Código QR" />
          </body>
        </html>
      `);
      printWindow.document.close();
      const imprimir = () => {
        printWindow.focus();
        printWindow.print();
        printWindow.close();
      };
      const img = printWindow.document.querySelector("img");
      if (img?.complete) imprimir();
      else img?.addEventListener("load", imprimir, { once: true });
    }
  };

  // Un clic en cualquier parte de la fila abre la ficha, salvo en sus botones y casillas.
  const abrirFicha = (e: ReactMouseEvent, id: string) => {
    if ((e.target as HTMLElement).closest("button, input, a, label, select, textarea")) return;
    if (window.getSelection()?.toString()) return; // estaba seleccionando texto para copiarlo
    setFichaId(id);
  };

  const filaEquipo = (item: Equipo, rama?: "medio" | "ultimo") => (
    <tr key={item.id} className={`inventario-fila${rama ? " inventario-hijo" : ""}`} onClick={(e) => abrirFicha(e, item.id)}>
      <td className="centrado">
        <input type="checkbox" checked={seleccion.has(item.id)} onChange={() => alternar(item.id)} aria-label={`Seleccionar ${item.id}`} />
      </td>
      <td className="negrita inventario-id">
        {rama && <span className="inventario-rama" aria-hidden="true">{rama === "ultimo" ? "└" : "├"}</span>}
        <button type="button" className="inventario-id__boton" onClick={() => setFichaId(item.id)} title="Ver la ficha del equipo">
          {item.id}
        </button>
      </td>
      <td className="inventario-col-nombre">
        <span className="inventario-nombre">
          {item.nombre}
          <button type="button" className="inventario-renombrar" onClick={() => renombrar([item], limpiarNombre(item.nombre))} title="Cambiar nombre" aria-label={`Cambiar nombre de ${item.id}`}>✏️</button>
        </span>
      </td>
      <td className="inventario-col-ubicacion"><Ubicacion texto={describirUbicacion(item)} /></td>
      <td>
        <button type="button" className="inventario-fecha" onClick={() => cambiarFechaIngreso(item)} title="Cambiar fecha de ingreso">
          {formatearFechaCorta(fechaIngresoDe(item)) || <span className="reporte-tenue">Sin registrar</span>}
        </button>
      </td>
      <td>
        <span className={`etiqueta inventario-estado--${claseEstado(item.estado)}`}>
          {item.estado}
        </span>
      </td>
      <td>{item.usuarioActual || <span className="reporte-tenue">—</span>}</td>

      <td className="inventario-col-acciones">
        <div className="inventario-fila-acciones">
          <button type="button" onClick={() => handleGenerateQR(item)} className="inventario-accion inventario-accion--qr" title="Ver Código QR del equipo" aria-label={`Ver código QR de ${item.id}`}>QR</button>
          <button type="button" onClick={() => setHistorialId(item.id)} className="inventario-accion" title="Ver préstamos, cambios de estado, ubicación y mantenimientos" aria-label={`Ver historial de ${item.id}`}>🕓 Historial</button>
          {!esEstado(item.estado, ESTADOS.FUERA_DE_SERVICIO) ? (
            <>
              <button type="button" onClick={() => handleToggleStatus(item)} className="inventario-accion" title="Cambiar estado (Prestar/Devolver)">🔄 Estado</button>
              <button type="button" onClick={() => handleDiscardEquipment(item)} className="inventario-accion inventario-accion--baja" title="Marcar como descompuesto o fuera de servicio">🚫 Baja</button>
            </>
          ) : (
            <button type="button" onClick={() => handleRestoreEquipment(item)} className="inventario-accion inventario-accion--reactivar" title="Volver a activar este equipo">✅ Reactivar</button>
          )}
        </div>
      </td>
    </tr>
  );

  const filaGrupo = (grupo: GrupoNombre<Equipo>) => {
    const abierto = abiertos.has(grupo.clave) || Boolean(busqueda);
    const marcados = grupo.equipos.filter((e) => seleccion.has(e.id)).length;
    const resumen = new Map<string, number>();
    grupo.equipos.forEach((e) => resumen.set(e.estado || "SIN ESTADO", (resumen.get(e.estado || "SIN ESTADO") ?? 0) + 1));
    return (
      <tr className="inventario-grupo">
        <td className="centrado">
          <input
            type="checkbox"
            checked={marcados === grupo.equipos.length}
            ref={(el) => {
              if (el) el.indeterminate = marcados > 0 && marcados < grupo.equipos.length;
            }}
            onChange={(e) => marcarGrupo(grupo, e.target.checked)}
            aria-label={`Seleccionar los ${grupo.equipos.length} equipos ${grupo.nombre}`}
          />
        </td>
        <td colSpan={2}>
          <button type="button" className="inventario-grupo__boton" onClick={() => alternarGrupo(grupo.clave)} aria-expanded={abierto}>
            <span className={`inventario-grupo__flecha${abierto ? " inventario-grupo__flecha--abierta" : ""}`} aria-hidden="true">▶</span>
            <b>{grupo.nombre}</b>
            <span className="inventario-grupo__cantidad">{grupo.equipos.length} equipos</span>
          </button>
          {grupo.variantes.length > 1 && (
            <span className="inventario-grupo__aviso" title={grupo.variantes.join(" · ")}>
              ⚠️ {grupo.variantes.length} formas de escribir el nombre
            </span>
          )}
        </td>
        <td colSpan={4}>
          <div className="inventario-grupo__estados">
            {[...resumen.entries()].map(([estado, cantidad]) => (
              <span key={estado} className={`etiqueta inventario-estado--${claseEstado(estado)}`}>
                {cantidad} {estado}
              </span>
            ))}
          </div>
        </td>
        <td className="inventario-col-acciones">
          <button
            type="button"
            className="inventario-accion"
            onClick={() => renombrar(grupo.equipos, grupo.nombre, grupo.variantes)}
            title="Poner el mismo nombre a todos los equipos del grupo"
          >
            ✏️ {grupo.variantes.length > 1 ? "Unificar nombre" : "Renombrar"}
          </button>
        </td>
      </tr>
    );
  };

  return (
    <div className="app-layout">
      <Sidebar />

      <main className="app-main">
        <header className="pagina-encabezado">
          <div>
            <h1 className="pagina-titulo">Inventario</h1>
            <p className="pagina-subtitulo">Consulta los equipos por edificio o categoría y asígnales su ubicación</p>
          </div>
          <div className="inventario-acciones">
            <Link to="/reportes" className="btn btn--secundario">📄 Reportes PDF y Excel</Link>
          </div>
        </header>

        <div className="inventario-vistas" role="tablist" aria-label="Vista del inventario">
          {VISTAS.map((v) => (
            <button
              key={v.clave}
              type="button"
              role="tab"
              aria-selected={vista === v.clave}
              className={`inventario-vista${vista === v.clave ? " inventario-vista--activa" : ""}`}
              onClick={() => cambiarVista(v.clave)}
            >
              {v.texto}
            </button>
          ))}
        </div>

        {vista === "edificio" && (
          <PanelEdificios
            equipos={reales}
            edificios={edificios}
            espacios={espacios}
            areas={areasCatalogo}
            edificio={edificio}
            espacio={espacio}
            area={area}
            onEdificio={(nombre) => {
              setEdificio(nombre);
              setEspacio(null);
              setArea(null);
            }}
            onEspacio={(nombre) => {
              setEspacio(nombre);
              setArea(null);
            }}
            onArea={setArea}
          />
        )}

        {vista === "categoria" && (
          <section className="inventario-categorias" aria-label="Categorías">
            <div className="inventario-categorias__lista">
              {areas.map((a) => (
                <button
                  key={a.categoria}
                  type="button"
                  className={`chip${categoria === a.categoria ? " chip--activo" : ""}`}
                  onClick={() => {
                    setCategoria(categoria === a.categoria ? null : a.categoria);
                    setSubcategoria(null);
                  }}
                >
                  {a.categoria} ({a.cantidad})
                </button>
              ))}
            </div>
            {categoria && subcategorias.length > 1 && (
              <div className="inventario-categorias__lista">
                <span className="panel-edificios__etiqueta">Subcategoría:</span>
                {subcategorias.map((s) => (
                  <button
                    key={s.clave}
                    type="button"
                    className={`chip${subcategoria === s.nombre ? " chip--activo" : ""}`}
                    onClick={() => setSubcategoria(subcategoria === s.nombre ? null : s.nombre)}
                  >
                    {s.nombre} ({s.cantidad})
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="inventario-herramientas">
          <div className="inventario-buscador">
            <span aria-hidden="true">🔍</span>
            <input
              type="search"
              aria-label="Buscar equipos"
              placeholder="Buscar por nombre, ID o ubicación..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <label className="inventario-agrupar">
            <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} />
            Agrupar equipos con el mismo nombre
          </label>
        </div>

        {seleccion.size > 0 && (
          <div className="inventario-seleccion" role="status">
            <span><b>{seleccion.size}</b> equipo{seleccion.size === 1 ? "" : "s"} seleccionado{seleccion.size === 1 ? "" : "s"}</span>
            <button type="button" className="btn btn--primario" onClick={() => setAsignando(true)}>📍 Asignar ubicación</button>
            <button type="button" className="btn btn--secundario" onClick={() => setSeleccion(new Set())}>Quitar selección</button>
          </div>
        )}

        <div className="tabla-tarjeta">
          <table className="tabla inventario-tabla">
            <thead>
              <tr>
                <th className="centrado">
                  <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} aria-label="Seleccionar todos los equipos de la lista" />
                </th>
                <th>ID EQUIPO</th>
                <th>NOMBRE / MODELO</th>
                <th>UBICACIÓN</th>
                <th>INGRESO</th>
                <th>ESTADO</th>
                <th>ÚLTIMO USUARIO</th>
                <th className="inventario-col-acciones">ACCIONES</th>
              </tr>
            </thead>
            {agrupar ? (
              grupos.map((grupo) => {
                if (grupo.equipos.length === 1) return <tbody key={grupo.clave}>{filaEquipo(grupo.equipos[0])}</tbody>;
                const abierto = abiertos.has(grupo.clave) || Boolean(busqueda);
                return (
                  <tbody key={grupo.clave} className={`inventario-bloque${abierto ? " inventario-bloque--abierto" : ""}`}>
                    {abierto && <tr className="inventario-espacio" aria-hidden="true"><td colSpan={8} /></tr>}
                    {filaGrupo(grupo)}
                    {abierto && (
                      <>
                        {grupo.equipos.map((item, i) => filaEquipo(item, i === grupo.equipos.length - 1 ? "ultimo" : "medio"))}
                        <tr className="inventario-grupo-fin">
                          <td colSpan={8}>
                            <span>
                              Fin del grupo <b>{grupo.nombre}</b> · {grupo.equipos.length} equipos
                            </span>
                            {!busqueda && (
                              <button type="button" className="inventario-grupo-fin__boton" onClick={() => alternarGrupo(grupo.clave)}>
                                ▲ Contraer
                              </button>
                            )}
                          </td>
                        </tr>
                        <tr className="inventario-espacio" aria-hidden="true"><td colSpan={8} /></tr>
                      </>
                    )}
                  </tbody>
                );
              })
            ) : (
              <tbody>{filteredEquipos.map((item) => filaEquipo(item))}</tbody>
            )}
          </table>

          {filteredEquipos.length === 0 && (
            <div className="tabla-vacia">No se encontraron equipos que coincidan.</div>
          )}
        </div>
      </main>

      {historialId && equipos.some((e) => e.id === historialId) && (
        <HistorialEquipo
          equipo={equipos.find((e) => e.id === historialId)!}
          onCerrar={() => setHistorialId(null)}
        />
      )}

      {fichaId && equipos.some((e) => e.id === fichaId) && (() => {
        const equipo = equipos.find((e) => e.id === fichaId)!;
        return (
          <FichaEquipo
            equipo={equipo}
            onCerrar={() => setFichaId(null)}
            onHistorial={() => {
              setFichaId(null);
              setHistorialId(equipo.id);
            }}
            onQR={() => void handleGenerateQR(equipo)}
            onEstado={() => void handleToggleStatus(equipo)}
          />
        );
      })()}

      {prestando && (
        <DialogoPrestamo
          key={prestando.id}
          equipo={prestando}
          usuario={userData?.nombre || "Usuario Web"}
          onCerrar={() => setPrestandoId(null)}
        />
      )}

      {asignando && (
        <DialogoUbicacion
          ids={[...seleccion]}
          edificios={edificios}
          espacios={espacios}
          areas={areasCatalogo}
          onListo={() => {
            setAsignando(false);
            setSeleccion(new Set());
          }}
          onCerrar={() => setAsignando(false)}
        />
      )}
    </div>
  );
}

// Cada tramo de la ubicación (Edificio › Espacio › Área) se mantiene en una sola línea
// para que no quede, por ejemplo, el "1" de "LABORATORIO 1" solo en el renglón de abajo.
function Ubicacion({ texto }: { texto: string }) {
  if (!texto) return <span className="reporte-tenue">Sin edificio</span>;
  return (
    <>
      {texto.split(" › ").map((parte, i) => (
        <Fragment key={i}>
          {i > 0 && " › "}
          <span className="inventario-ubicacion__parte">{parte}</span>
        </Fragment>
      ))}
    </>
  );
}

