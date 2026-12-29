import { event } from '@/config/event';
import DoorScanner from '@/components/DoorScanner';
import { requireDoor } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: `Kapı — ${event.name}`, robots: { index: false, follow: false } };

/** Kapı görevlisinin ekranı: yalnızca okutma ve isimle arama. Admin panelinden yollanan özel linkle açılır. */
export default async function StaffDoorPage() {
  if (await requireDoor()) return <DoorScanner staff />;
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center px-6 text-center">
      <p className="font-logo text-2xl font-bold tracking-[0.15em] text-gold">{event.name}</p>
      <h1 className="mt-6 text-2xl font-bold">Kapı ekranı kapalı</h1>
      <p className="mt-3 text-white/70">Sana WhatsApp’tan yollanan kapı linkini yeniden aç. Linkin yoksa organizatörden iste.</p>
    </main>
  );
}
