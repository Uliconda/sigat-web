export function allowedOrigins(): string[] {
  return (Deno.env.get("APP_ORIGIN") ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function isOriginAllowed(origin: string) {
  return !origin || allowedOrigins().includes(origin);
}

export function getCorsHeaders(origin = ""): Record<string, string> {
  const origins = allowedOrigins();
  return {
    "Access-Control-Allow-Origin": origins.includes(origin) ? origin : origins[0] ?? "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

export function jsonResponse(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(origin), "Content-Type": "application/json" },
  });
}
