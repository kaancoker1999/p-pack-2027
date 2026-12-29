import { redirect } from 'next/navigation';
import { event } from '@/config/event';
import DoorScanner from '@/components/DoorScanner';
import { requireAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: `Kapı — ${event.name}`, robots: { index: false } };

export default async function DoorPage() {
  if (!(await requireAdmin())) redirect('/admin/login?next=/admin/kapi');
  return <DoorScanner />;
}
