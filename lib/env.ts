/** Sitenin dış adresi (e-postalardaki linkler için). */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/**
 * Kayıtlar 31 Aralık 2026'da kapatıldı: ana sayfa ve kayıt formu "kapandı" der, /api/register kayıt almaz.
 * Giriş kodları (/kod), kapı ekranı (/kapi) ve admin paneli bundan etkilenmez.
 * Yeniden açmak için REGISTRATION_OPEN=1 tanımlayın.
 */
export const registrationOpen = () => process.env.REGISTRATION_OPEN === '1';
