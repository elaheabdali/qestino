import { LegalPage } from "../LegalPage";

export default function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  return <LegalPage params={params} doc="privacy" />;
}
