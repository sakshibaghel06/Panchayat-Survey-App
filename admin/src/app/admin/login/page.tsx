import { ProductionLogin } from "@/components/production-login";
export default function AdminLoginPage() {
  return <ProductionLogin admin allowedRole="super_admin" roleTitle="Super Admin" />;
}
