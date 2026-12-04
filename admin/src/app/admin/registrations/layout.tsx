import { ProductionRouteGuard } from "@/components/production-route-guard";

const SUPER_ADMIN_ROLES = ["super_admin"] as const;

export default function RegistrationRequestsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <ProductionRouteGuard allowedRoles={SUPER_ADMIN_ROLES} loginPath="/admin/login">
      {children}
    </ProductionRouteGuard>
  );
}
