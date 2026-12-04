"use client";

import { ProductionRouteGuard } from "@/components/production-route-guard";

const OPERATOR_ROLES = ["survey_operator"] as const;

export default function SurveyLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <ProductionRouteGuard allowedRoles={OPERATOR_ROLES} loginPath="/login">
      {children}
    </ProductionRouteGuard>
  );
}
