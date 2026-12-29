import { z } from 'zod';
import { doorRoute } from '@/lib/admin-api';
import { json, parseJson } from '@/lib/http';
import { addAtDoor } from '@/lib/pass';
import { namePart } from '@/lib/validation';

export const runtime = 'nodejs';

const schema = z.object({ firstName: namePart, lastName: namePart, payment: z.enum(['cash', 'iban']) });

/** Listede olmayan kişi: kapıda kaydedilir, ödemesi işaretlenir ve içeri alınır. */
export const POST = doorRoute(async (req, session) => {
  const parsed = await parseJson(req, schema);
  if ('error' in parsed) return parsed.error;
  return json(await addAtDoor(parsed.data, session.user));
});
