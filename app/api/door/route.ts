import { z } from 'zod';
import { adminRoute, doorRoute } from '@/lib/admin-api';
import { audit } from '@/lib/audit';
import { fail, json, parseJson } from '@/lib/http';
import { enter, enteredIds, findByCode, passCode, undoEntry } from '@/lib/pass';
import { listRegistrations } from '@/lib/registrations';

export const runtime = 'nodejs';

const enterSchema = z.object({ code: z.string().max(200), payment: z.enum(['cash', 'iban']).optional() });
const undoSchema = z.object({ code: z.string().max(200) });

/** Kapı listesi: isimle arama ve içerideki kişi sayısı. Telefon numarası içermez. */
export const GET = doorRoute(async () => {
  const [rows, inside] = await Promise.all([listRegistrations(), enteredIds()]);
  return json({
    guests: rows
      .map((r) => ({
        code: passCode(r),
        name: `${r.firstName} ${r.lastName}`,
        invitedBy: r.invitedBy,
        paid: r.payment !== 'unpaid',
        inside: inside.has(r.id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
  });
});

/** Kodu okut / kişiyi içeri al. payment verilirse ödeme de işaretlenir (yalnızca adminler). */
export const POST = doorRoute(async (req, session) => {
  const parsed = await parseJson(req, enterSchema);
  if ('error' in parsed) return parsed.error;
  if (parsed.data.payment && session.role !== 'admin') return fail('forbidden', 403);
  return json(await enter(parsed.data.code, session.user, parsed.data.payment));
});

/** Yanlışlıkla (ya da denemede) yapılan girişi geri al. */
export const DELETE = adminRoute(async (req, session) => {
  const parsed = await parseJson(req, undoSchema);
  if ('error' in parsed) return parsed.error;
  const row = await findByCode(parsed.data.code);
  if (!row) return fail('not_found', 404);
  await undoEntry(row.id);
  await audit(session.user, 'door.undo', row.id, { name: `${row.firstName} ${row.lastName}` });
  return json({ ok: true });
});
