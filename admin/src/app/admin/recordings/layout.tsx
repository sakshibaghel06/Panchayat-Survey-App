"use client";

import type { ReactNode } from "react";
import { ProductionRouteGuard } from "@/components/production-route-guard";
import type { ApplicationRole } from "@/lib/application-roles";

const SUPER_ADMIN_ROLES: readonly ApplicationRole[] = ["super_admin"];

export default function RecordingsLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ProductionRouteGuard allowedRoles={SUPER_ADMIN_ROLES} loginPath="/admin/login">
      {children}
    </ProductionRouteGuard>
  );
}
