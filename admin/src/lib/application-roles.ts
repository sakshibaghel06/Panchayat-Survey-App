export type ApplicationRole = "super_admin" | "panchayat_admin" | "survey_operator";

export type DatabaseRole = ApplicationRole | "admin" | "panchayat";

export function isApplicationRole(role: string): role is ApplicationRole {
  return role === "super_admin" || role === "panchayat_admin" || role === "survey_operator";
}

export const applicationRoleLabels: Record<ApplicationRole, string> = {
  super_admin: "Super Admin",
  panchayat_admin: "Panchayat Administrator",
  survey_operator: "Survey Operator",
};

export function mapDatabaseRole(role: unknown): ApplicationRole | null {
  if (role === "super_admin" || role === "panchayat_admin" || role === "panchayat") {
    return role === "panchayat" ? "survey_operator" : role;
  }

  // Legacy admins have broader database permissions; mapping them to either
  // administrator role in the UI would not reduce those direct-API privileges.
  return null;
}

export function dashboardPathForRole(role: ApplicationRole): string {
  switch (role) {
    case "super_admin":
      return "/super-admin/dashboard";
    case "panchayat_admin":
      return "/panchayat-admin/dashboard";
    case "survey_operator":
      return "/dashboard";
  }
}

export function loginPathForRole(role: ApplicationRole): string {
  switch (role) {
    case "super_admin":
      return "/admin/login";
    case "panchayat_admin":
      return "/panchayat-admin/login";
    case "survey_operator":
      return "/login";
  }
}
