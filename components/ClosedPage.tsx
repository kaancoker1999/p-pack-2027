import PageShell from '@/components/PageShell';
import type { Dict, Locale } from '@/i18n';

/** Kayıtlar kapalıyken ana sayfanın ve kayıt formunun yerinde görünür. */
export default function ClosedPage({ t, locale }: { t: Dict; locale: Locale }) {
  return (
    <PageShell t={t} locale={locale} width="max-w-md">
      <div className="card text-center">
        <h1 className="font-display text-2xl font-bold">{t.closed.title}</h1>
        <p className="mt-3 text-sm text-white/70">{t.closed.text}</p>
      </div>
    </PageShell>
  );
}
