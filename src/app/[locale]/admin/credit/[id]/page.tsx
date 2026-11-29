import { setRequestLocale } from "next-intl/server";
import { AdminCreditDetail } from "@/components/AdminCreditDetail";

export default async function AdminCreditDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return <AdminCreditDetail id={id} />;
}
