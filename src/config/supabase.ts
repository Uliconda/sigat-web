import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY. Configúralas en .env.local."
  );
}

const parametrosEnlace = new URLSearchParams(
  `${window.location.hash.replace(/^#/, "")}&${window.location.search.replace(/^\?/, "")}`
);

export interface EnlaceRecuperacion {
  pendiente: boolean;
  error: string | null;
}

export const enlaceRecuperacion: EnlaceRecuperacion = {
  pendiente: parametrosEnlace.get("type") === "recovery" && !parametrosEnlace.get("error"),
  error:
    parametrosEnlace.get("error_code") === "otp_expired"
      ? "El enlace para restablecer la contraseña venció o ya se usó. Solicita uno nuevo."
      : parametrosEnlace.get("error_description")
        ? "El enlace para restablecer la contraseña no es válido. Solicita uno nuevo."
        : null,
};

export function terminarRecuperacion(): void {
  enlaceRecuperacion.pendiente = false;
  enlaceRecuperacion.error = null;
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
