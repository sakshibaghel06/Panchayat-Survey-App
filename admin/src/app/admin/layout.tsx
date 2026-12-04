"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ProductionShell } from "@/components/production-shell";
import { ProductionRouteGuard } from "@/components/production-route-guard";
import type { ApplicationRole } from "@/lib/application-roles";

const ADMINISTRATION_ROLES = ["super_admin", "panchayat_admin"] as const;

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  if (pathname === "/admin/login") return children;
  return <AdministrationLayout>{children}</AdministrationLayout>;
}

function AdministrationLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [role, setRole] = useState<ApplicationRole>("super_admin");
  return (
    <ProductionRouteGuard
      allowedRoles={ADMINISTRATION_ROLES}
      loginPath="/admin/login"
      onRoleResolved={setRole}
    >
      <ProductionShell role={role} title="Administration">{children}</ProductionShell>
    </ProductionRouteGuard>
  );
}
