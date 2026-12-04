import { ProductionLogin } from "@/components/production-login";
export default function PanchayatAdminLoginPage() {
  return <ProductionLogin allowedRole="panchayat_admin" roleTitle="Panchayat Administrator" />;
}
