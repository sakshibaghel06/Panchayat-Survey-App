"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import {
  dashboardPathForRole,
  type ApplicationRole,
} from "@/lib/application-roles";
import { getProductionIdentity, signOutProductionSession } from "@/lib/production-session";

type GuardState =
  | { status: "checking" }
  | { status: "authorized" }
  | { status: "unavailable"; message: string }
  | { status: "denied"; message: string };

const roleLabels: Record<ApplicationRole, string> = {
  super_admin: "Super Admin",
  panchayat_admin: "Panchayat Administrator",
  survey_operator: "Survey Operator",
};

export function ProductionRouteGuard({
  children,
  allowedRoles,
  loginPath,
  onRoleResolved,
}: {
  children: ReactNode;
  allowedRoles: readonly ApplicationRole[];
  loginPath: string;
  onRoleResolved?: (role: ApplicationRole) => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<GuardState>({ status: "checking" });
  const roleKey = allowedRoles.join(",");

  useEffect(() => {
    let active = true;
    let checking = false;
    const supabase = isSupabaseConfigured ? getSupabaseClient() : null;

    async function checkSession() {
      if (checking) return;
      checking = true;
      try {
        const identityResult = await getProductionIdentity();
        if (!active) return;
        if (identityResult.status === "signed_out") {
          setState({ status: "denied", message: "Your session has ended. Please sign in again." });
          router.replace(loginPath);
          return;
        }
        if (identityResult.status === "account_inactive") {
          await signOutProductionSession("local");
          if (!active) return;
          setState({ status: "denied", message: "This account is currently disabled. Contact your administrator." });
          router.replace(loginPath);
          return;
        }
        if (identityResult.status === "profile_missing") {
          await signOutProductionSession("local");
          if (!active) return;
          setState({ status: "denied", message: "This account does not have an active application profile." });
          router.replace(loginPath);
          return;
        }
        if (identityResult.status === "role_unrecognized") {
          await signOutProductionSession("local");
          if (!active) return;
          setState({ status: "denied", message: "This account requires administrator review before it can access the application." });
          router.replace(loginPath);
          return;
        }
        if (identityResult.status === "panchayat_inactive") {
          await signOutProductionSession("local");
          if (!active) return;
          setState({ status: "denied", message: "This account is not assigned to an active Panchayat." });
          router.replace(loginPath);
          return;
        }

        const { role } = identityResult.identity;
        if (!allowedRoles.includes(role)) {
          setState({ status: "denied", message: `This workspace is restricted to ${allowedRoles.map((item) => roleLabels[item]).join(" or ")}.` });
          router.replace(dashboardPathForRole(role));
          return;
        }
        onRoleResolved?.(role);
        setState({ status: "authorized" });
      } catch (error) {
        if (!active) return;
        setState({
          status: "unavailable",
          message: error instanceof Error ? error.message : "The account session could not be verified.",
        });
      } finally {
        checking = false;
      }
    }

    const timer = window.setTimeout(() => void checkSession(), 0);
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (event === "TOKEN_REFRESHED" && !session)) {
        setState({ status: "denied", message: "Your session has ended. Please sign in again." });
        router.replace(loginPath);
      } else if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        window.setTimeout(() => void checkSession(), 0);
      }
    }).data.subscription;

    return () => {
      active = false;
      window.clearTimeout(timer);
      subscription?.unsubscribe();
    };
  }, [allowedRoles, loginPath, onRoleResolved, roleKey, router]);

  if (state.status === "checking") {
    return <main className="loading-screen"><span className="loading-spinner" /><p>Verifying secure account access...</p></main>;
  }
  if (state.status === "authorized") return children;

  return (
    <main className="loading-screen" role={state.status === "unavailable" ? "alert" : "status"}>
      <p>{state.message}</p>
      {state.status === "unavailable" ? <button className="button button-secondary" onClick={() => window.location.reload()}>Retry verification</button> : null}
    </main>
  );
}
