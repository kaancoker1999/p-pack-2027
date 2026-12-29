import { adminRoute } from '@/lib/admin-api';
import { fail, json } from '@/lib/http';
import { markSent } from '@/lib/pass';
import { registrationIdSchema } from '@/lib/validation';

export const runtime = 'nodejs';

/** "WhatsApp'tan yolla" düğmesine basıldı: panelde yollandı olarak işaretle. */
export const POST = adminRoute<{ id: string }>(async (_req, session, params) => {
  const id = registrationIdSchema.safeParse(params.id);
  if (!id.success) return fail('validation', 400);
  await markSent(id.data, session.user);
  return json({ ok: true });
});
