import type { User } from "@supabase/supabase-js";
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigurationError } from "@/lib/supabase";
import { mapDatabaseRole, type ApplicationRole } from "@/lib/application-roles";
import { getOfflineIdentity, removeOfflineIdentity, saveOfflineIdentity } from "@/lib/browser-offline";

export type ProductionIdentity = {
  user: User;
  role: ApplicationRole;
  panchayatId: string | null;
};

export type ProductionIdentityResult =
  | { status: "signed_out" }
  | { status: "account_inactive" }
  | { status: "profile_missing" }
  | { status: "role_unrecognized" }
  | { status: "panchayat_inactive" }
  | { status: "ready"; identity: ProductionIdentity };

export class ProductionIdentityUnavailableError extends Error {
  constructor() {
    super("Your account could not be verified with the backend. Check your connection and try again.");
    this.name = "ProductionIdentityUnavailableError";
  }
}

async function verifyBackendRequest<T>(
  request: PromiseLike<{ data: T; error: unknown }>,
): Promise<T> {
  try {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  } catch {
    throw new ProductionIdentityUnavailableError();
  }
}

export async function getProductionIdentity(): Promise<ProductionIdentityResult> {
  if (!isSupabaseConfigured) {
    throw new Error(supabaseConfigurationError ?? "Supabase configuration is incomplete.");
  }

  const supabase = getSupabaseClient();
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) return { status: "signed_out" };
    const cachedIdentity = await getOfflineIdentity(sessionData.session.user.id);
    if (!cachedIdentity) return { status: "profile_missing" };
    return {
      status: "ready",
      identity: {
        user: sessionData.session.user,
        role: cachedIdentity.role,
        panchayatId: cachedIdentity.panchayat_id,
      },
    };
  }

  let user: User | null;
  try {
    const response = await supabase.auth.getUser();
    if (response.error) throw response.error;
    user = response.data.user;
  } catch {
    throw new ProductionIdentityUnavailableError();
  }
  if (!user) return { status: "signed_out" };
  if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
    return { status: "account_inactive" };
  }

  const profileIsActive = await verifyBackendRequest(supabase.rpc("current_profile_is_active"));
  if (!profileIsActive) return { status: "account_inactive" };

  const canAccessApplication = await verifyBackendRequest(supabase.rpc("current_profile_can_access_application"));
  if (!canAccessApplication) return { status: "panchayat_inactive" };

  const profile = await verifyBackendRequest(supabase
    .from("profiles")
    .select("role,panchayat_id")
    .eq("id", user.id)
    .maybeSingle());
  if (!profile) return { status: "profile_missing" };

  const role = mapDatabaseRole(profile.role);
  if (!role) return { status: "role_unrecognized" };

  if (role !== "super_admin") {
    if (!profile.panchayat_id) return { status: "panchayat_inactive" };
    const panchayat = await verifyBackendRequest(supabase
      .from("panchayats")
      .select("is_active")
      .eq("id", profile.panchayat_id)
      .maybeSingle());
    if (!panchayat?.is_active) return { status: "panchayat_inactive" };
  }

  try {
    await saveOfflineIdentity({
      user_id: user.id,
      role,
      panchayat_id: profile.panchayat_id,
      verified_at: new Date().toISOString(),
    });
  } catch (cacheError) {
    console.error("Could not save the verified offline account context:", cacheError);
  }

  return {
    status: "ready",
    identity: {
      user,
      role,
      panchayatId: profile.panchayat_id,
    },
  };
}

export async function signOutProductionSession(scope: "global" | "local" = "global"): Promise<void> {
  if (!isSupabaseConfigured) return;
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const { error } = await supabase.auth.signOut({ scope });
  if (error) throw error;
  if (sessionData.session) {
    try {
      await removeOfflineIdentity(sessionData.session.user.id);
    } catch (cacheError) {
      console.error("Could not clear the offline account context after sign out:", cacheError);
    }
  }
}
