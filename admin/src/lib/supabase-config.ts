const CONFIGURATION_ERROR = {
  missingUrl: "Supabase project URL is missing. Set NEXT_PUBLIC_SUPABASE_URL in admin/.env.local.",
  invalidUrl: "Supabase project URL must be an absolute HTTPS URL. HTTP is allowed only for localhost development.",
  missingKey: "A public Supabase key is missing. Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY in admin/.env.local.",
  invalidKey: "Use a public Supabase publishable or anon key in the browser. Secret and service-role keys are not safe for client configuration.",
} as const;

function isValidSupabaseUrl(value: string): boolean {
  if (/YOUR_PROJECT_REF|YOUR_SUPABASE/i.test(value)) return false;
  try {
    const url = new URL(value);
    const localHttp = url.protocol === "http:"
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const secureHttps = url.protocol === "https:";
    return (secureHttps || localHttp)
      && Boolean(url.hostname)
      && !url.username
      && !url.password
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

function isPublicSupabaseKey(value: string): boolean {
  if (value.startsWith("sb_secret_") || value.startsWith("sb_service_role_")) return false;
  if (value.startsWith("sb_publishable_")) return value.length > "sb_publishable_".length;

  const parts = value.split(".");
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(globalThis.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="))) as {
      role?: unknown;
    };
    return payload.role === "anon";
  } catch {
    return false;
  }
}

export function getSupabaseConfigurationError(
  urlValue: string | undefined,
  publishableKeyValue: string | undefined,
  anonKeyValue: string | undefined,
): string | null {
  const url = urlValue?.trim() ?? "";
  const key = publishableKeyValue?.trim() || anonKeyValue?.trim() || "";

  if (!url) return CONFIGURATION_ERROR.missingUrl;
  if (!isValidSupabaseUrl(url)) return CONFIGURATION_ERROR.invalidUrl;
  if (!key) return CONFIGURATION_ERROR.missingKey;
  if (!isPublicSupabaseKey(key)) return CONFIGURATION_ERROR.invalidKey;
  return null;
}
