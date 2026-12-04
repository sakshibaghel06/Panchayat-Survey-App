import { ProductionLogin } from "@/components/production-login";
export default function SuperAdminLoginPage() {
  return <ProductionLogin allowedRole="super_admin" roleTitle="Super Admin" />;
}
