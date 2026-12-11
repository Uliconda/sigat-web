export interface CambioTiempoReal<Fila> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Fila | Record<string, never> | null;
  old: Partial<Fila> | null;
}

export type EstadoCanal = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

export interface OpcionesSuscripcion<Fila, Salida> {
  cargar: () => Promise<Fila[]>;
  conectar: (
    onCambio: (cambio: CambioTiempoReal<Fila>) => void,
    onEstado: (status: EstadoCanal | string, error?: Error) => void
  ) => () => void;
  incluir?: (fila: Fila) => boolean;
  mapear?: (fila: Fila) => Salida;
  idDe?: (fila: Partial<Fila>) => unknown;
}

export type OnData<Salida> = (filas: Salida[]) => void;
export type OnError = (error: unknown) => void;
export type Suscribir<Salida> = (onData: OnData<Salida>, onError?: OnError) => () => void;

const idPorDefecto = (fila: object): unknown => (fila as { id?: unknown }).id;

export function crearSuscripcionCompartida<Fila extends object, Salida = Fila>({
  cargar,
  conectar,
  incluir = () => true,
  mapear = (fila) => fila as unknown as Salida,
  idDe = idPorDefecto,
}: OpcionesSuscripcion<Fila, Salida>): Suscribir<Salida> {
  const oyentes = new Set<{ onData: OnData<Salida>; onError?: OnError }>();
  let filas: Map<unknown, Fila> | null = null;
  let cerrar: (() => void) | null = null;
  let cargando: Promise<void> | null = null;
  let necesitaRecarga = false;
  let ultimaLista: Salida[] | null = null;
  let pendientes: CambioTiempoReal<Fila>[] = [];

  const emitir = () => {
    if (!filas) return;
    const lista = Array.from(filas.values(), mapear);
    ultimaLista = lista;
    for (const { onData } of oyentes) onData(lista);
  };

  const fallar = (error: unknown) => {
    for (const { onError } of oyentes) onError?.(error);
  };

  const aplicarEnMapa = (mapa: Map<unknown, Fila>, { eventType, new: nueva, old: anterior }: CambioTiempoReal<Fila>) => {
    if (eventType === "DELETE") return mapa.delete(idDe(anterior ?? {}));
    if (!nueva || Object.keys(nueva).length === 0) return false;
    const fila = nueva as Fila;
    if (incluir(fila)) {
      mapa.set(idDe(fila), fila);
      return true;
    }
    return mapa.delete(idDe(fila));
  };

  const recargar = (): Promise<void> => {
    if (cargando) return cargando;
    cargando = cargar()
      .then((datos) => {
        if (!cerrar) return;
        const mapa = new Map(datos.filter(incluir).map((fila) => [idDe(fila), fila] as const));
        const atrasados = pendientes;
        pendientes = [];
        for (const cambio of atrasados) aplicarEnMapa(mapa, cambio);
        filas = mapa;
        emitir();
      })
      .catch(fallar)
      .finally(() => {
        cargando = null;
      });
    return cargando;
  };

  const aplicarCambio = (cambio: CambioTiempoReal<Fila>) => {
    if (cargando || !filas) {
      pendientes.push(cambio);
      return;
    }
    if (aplicarEnMapa(filas, cambio)) emitir();
  };

  const alCambiarEstado = (status: string, error?: Error) => {
    if (status === "SUBSCRIBED") {
      if (necesitaRecarga) {
        necesitaRecarga = false;
        void recargar();
      }
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      necesitaRecarga = true;
      fallar(error ?? new Error(`Se perdió la conexión en tiempo real (${status}).`));
    }
  };

  return function suscribir(onData, onError) {
    const oyente = { onData, onError };
    oyentes.add(oyente);

    if (!cerrar) {
      cerrar = conectar(aplicarCambio, alCambiarEstado);
      void recargar();
    } else if (ultimaLista) {
      onData(ultimaLista);
    }

    return () => {
      oyentes.delete(oyente);
      if (oyentes.size === 0 && cerrar) {
        const cerrarCanal = cerrar;
        cerrar = null;
        filas = null;
        ultimaLista = null;
        pendientes = [];
        necesitaRecarga = false;
        cerrarCanal();
      }
    };
  };
}
