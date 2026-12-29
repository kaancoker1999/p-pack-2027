import QRCode from 'qrcode';
import type { Metadata } from 'next';
import { event } from '@/config/event';
import { cookies } from 'next/headers';
import { DEFAULT_LOCALE, LOCALE_COOKIE, getDict, isLocale } from '@/i18n';
import PageShell from '@/components/PageShell';
import { siteUrl } from '@/lib/env';
import { formatEventDate, formatEventTime } from '@/lib/format';
import { findByCode, getEntry, passCode } from '@/lib/pass';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: `Giriş kodu — ${event.name}`,
  description: 'Sana özel giriş kodun.',
  openGraph: { title: `Giriş kodu — ${event.name}`, description: 'Sana özel giriş kodun.', images: ['/poster.jpg'] },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** Misafirin kendi QR kodu. Bağlantıyı açmak kodu KULLANMAZ; yalnızca kapıdaki okutma kullanır. */
export default async function PassPage({ params }: { params: Promise<{ code: string }> }) {
  const row = await findByCode((await params).code);
  // Misafir sayfada dili kendisi değiştirdiyse o, yoksa panelde seçilen dil
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(chosen) ? chosen : (row?.locale ?? DEFAULT_LOCALE);
  const t = getDict(locale);
  const paid = row !== null && row.payment !== 'unpaid';

  if (!row || !paid) {
    return (
      <PageShell t={t} locale={locale} width="max-w-md">
        <div className="card text-center">
          <h1 className="font-display text-2xl font-bold">{t.pass.invalid}</h1>
          <p className="mt-3 text-sm text-white/60">{t.pass.invalidHint}</p>
        </div>
      </PageShell>
    );
  }

  const code = passCode(row);
  const [qr, entry] = await Promise.all([
    QRCode.toString(`${siteUrl()}/kod/${code}`, { type: 'svg', margin: 3, errorCorrectionLevel: 'M' }),
    getEntry(row.id),
  ]);

  return (
    <PageShell t={t} locale={locale} width="max-w-md">
      <article className="overflow-hidden rounded-3xl border border-gold/70 bg-ink text-center shadow-[0_0_80px_rgba(139,0,0,0.45)]">
        <div className="bg-gradient-to-b from-blood to-[#3d0000] px-6 py-6">
          <p className="gold-text font-logo text-3xl font-bold tracking-[0.12em]">{event.name}</p>
          <p className="mt-2 text-sm font-semibold">
            {formatEventDate(locale)} · {formatEventTime()}
          </p>
          <a href={event.venue.mapsUrl} target="_blank" rel="noreferrer" className="text-sm text-white/80 underline underline-offset-4">
            {event.venue.name} ({event.venue.addressNote[locale]})
          </a>
        </div>
        <div className="px-6 pb-7 pt-6">
          <h1 className="font-display text-3xl font-bold leading-tight">
            {row.firstName} {row.lastName}
          </h1>
          <div
            className={`mx-auto mt-5 w-full max-w-[280px] overflow-hidden rounded-2xl bg-white p-1 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full ${entry ? 'opacity-20' : ''}`}
            role="img"
            aria-label={t.pass.qrLabel}
            dangerouslySetInnerHTML={{ __html: qr }}
          />
          <p className="mt-5 text-base font-semibold">{entry ? t.pass.used : t.pass.show}</p>
          <p className="mt-2 text-sm text-white/60">{t.pass.personal}</p>
        </div>
      </article>
    </PageShell>
  );
}
