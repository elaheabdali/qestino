import { LegalPage } from "../LegalPage";

export default function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  return <LegalPage params={params} doc="terms" />;
}
