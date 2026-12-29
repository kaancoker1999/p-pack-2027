import { z } from 'zod';
import { adminRoute } from '@/lib/admin-api';
import { fail, json, parseJson } from '@/lib/http';
import { checkDoorPayment } from '@/lib/pass';
import { registrationIdSchema } from '@/lib/validation';

export const runtime = 'nodejs';

/** Kapıda alınan ödemeyi "kontrol edildi" olarak işaretle ya da işareti kaldır. */
export const POST = adminRoute<{ id: string }>(async (req, session, params) => {
  const id = registrationIdSchema.safeParse(params.id);
  if (!id.success) return fail('validation', 400);
  const parsed = await parseJson(req, z.object({ checked: z.boolean() }));
  if ('error' in parsed) return parsed.error;
  return (await checkDoorPayment(id.data, parsed.data.checked ? session.user : null)) ? json({ ok: true }) : fail('not_found', 404);
});
