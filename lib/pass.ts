import { createCipheriv, createDecipheriv, createHmac, timingSafeEqual } from 'crypto';
import { audit } from './audit';
import { kv } from './store';
import { updateRegistration, type Payment, type Registration } from './registrations';

/**
 * Giriş kodu: kayıt kimliği + imza, tek AES bloğu olarak şifrelenir (32 hex karakter).
 * - Kişiye özeldir, tahmin edilemez, içinden telefon numarası okunamaz.
 * - Ayrıca saklanmaz; kayıt silinip yeniden açılırsa (createdAt değişir) eski kod geçersiz olur.
 * - SESSION_SECRET değişirse gönderilmiş TÜM kodlar geçersiz olur. Kodlar yollandıktan sonra değiştirmeyin.
 * Tek kullanımlık olması `in/<kayıt>` anahtarının yalnızca yoksa yazılmasıyla sağlanır (atomik).
 */
const CODE_RE = /^[0-9a-f]{32}$/;

function secret(label: string): Buffer {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET tanımlı değil ya da 32 karakterden kısa.');
  return createHmac('sha256', s).update(label).digest();
}
const encKey = () => secret('gate-pass-enc').subarray(0, 16);
const mac = (r: Pick<Registration, 'id' | 'createdAt'>) =>
  createHmac('sha256', secret('gate-pass-mac')).update(`${r.id}|${r.createdAt}`).digest().subarray(0, 8);

export function passCode(r: Pick<Registration, 'id' | 'createdAt'>): string {
  const block = Buffer.alloc(16);
  block.writeBigUInt64BE(BigInt(r.id), 0);
  mac(r).copy(block, 8);
  const c = createCipheriv('aes-128-ecb', encKey(), null).setAutoPadding(false);
  return Buffer.concat([c.update(block), c.final()]).toString('hex');
}

/** Kodun sahibi; kod uydurma ya da eskiyse null. */
export async function findByCode(raw: string): Promise<Registration | null> {
  const code = raw.trim().toLowerCase();
  if (!CODE_RE.test(code)) return null;
  const d = createDecipheriv('aes-128-ecb', encKey(), null).setAutoPadding(false);
  const block = Buffer.concat([d.update(Buffer.from(code, 'hex')), d.final()]);
  const id = block.readBigUInt64BE(0).toString();
  if (!/^\d{8,15}$/.test(id)) return null;
  const row = await kv().get<Registration>(`reg/${id}`);
  return row && timingSafeEqual(mac(row), block.subarray(8)) ? row : null;
}

/** Kapı görevlisinin linkindeki gizli parça */
export const doorToken = () => secret('door-link').toString('hex').slice(0, 32);
export const isDoorToken = (t: string) => CODE_RE.test(t) && timingSafeEqual(Buffer.from(t), Buffer.from(doorToken()));

type Stamp = { at: string; by: string };
export const getEntry = (id: string) => kv().get<Stamp>(`in/${id}`);

export type DoorResult =
  | { result: 'OK' | 'UNPAID'; code: string; name: string; invitedBy: string }
  | { result: 'USED'; code: string; name: string; invitedBy: string; at: string | null; by: string | null }
  | { result: 'INVALID' };

/** Kapıdan giriş. Aynı kişi ikinci kez, aynı anda iki telefondan okutulsa bile, giremez. */
export async function enter(code: string, admin: string, payment?: Exclude<Payment, 'unpaid'>): Promise<DoorResult> {
  const row = await findByCode(code);
  if (!row) return { result: 'INVALID' };
  const who = { code: passCode(row), name: `${row.firstName} ${row.lastName}`, invitedBy: row.invitedBy };
  if (row.payment === 'unpaid') {
    if (!payment) return { result: 'UNPAID', ...who };
    await updateRegistration(row.id, { payment }, admin);
    await recordDoorPayment(row.id, admin, false);
  }
  const stamp: Stamp = { at: new Date().toISOString(), by: admin };
  if (await kv().set(`in/${row.id}`, stamp, { onlyIfNew: true })) return { result: 'OK', ...who };
  const first = await getEntry(row.id);
  return { result: 'USED', ...who, at: first?.at ?? null, by: first?.by ?? null };
}

/** Kapıda alınan ödeme: adminler panelden tek tek kontrol eder. */
export type DoorPayment = Stamp & { isNew: boolean; checkedBy: string | null };
const recordDoorPayment = (id: string, by: string, isNew: boolean) =>
  kv().set(`doorpay/${id}`, { at: new Date().toISOString(), by, isNew, checkedBy: null } satisfies DoorPayment);

export async function doorPayments(): Promise<Map<string, DoorPayment>> {
  const store = kv();
  const keys = await store.list('doorpay/');
  const rows = await Promise.all(keys.map(async (k) => [k.slice('doorpay/'.length), await store.get<DoorPayment>(k, { exists: true })] as const));
  return new Map(rows.filter((x): x is readonly [string, DoorPayment] => x[1] !== null));
}

export async function checkDoorPayment(id: string, checkedBy: string | null): Promise<boolean> {
  const before = await kv().get<DoorPayment>(`doorpay/${id}`);
  if (!before) return false;
  await kv().set(`doorpay/${id}`, { ...before, checkedBy });
  return true;
}

/** Listede olmayan kişi. Telefon sorulmaz; kimlik 99 + zaman damgasıdır (15 hane, gerçek numarayla çakışmaz). */
export async function addAtDoor(
  input: { firstName: string; lastName: string; payment: Exclude<Payment, 'unpaid'> },
  by: string,
): Promise<DoorResult> {
  const store = kv();
  const now = new Date();
  const base = { ...input, phone: '', invitedBy: 'Kapı', locale: 'tr' as const, gender: null, createdAt: now.toISOString() };
  let row: Registration;
  let n = now.getTime();
  do row = { id: `99${n++}`, ...base };
  while (!(await store.set(`reg/${row.id}`, row, { onlyIfNew: true })));
  await Promise.all([
    store.set(`in/${row.id}`, { at: now.toISOString(), by } satisfies Stamp),
    recordDoorPayment(row.id, by, true),
    audit(by, 'door.new', row.id, { name: `${row.firstName} ${row.lastName}`, from: 'unpaid', to: row.payment }),
  ]);
  return { result: 'OK', code: passCode(row), name: `${row.firstName} ${row.lastName}`, invitedBy: row.invitedBy };
}

export const undoEntry = (id: string) => kv().del(`in/${id}`);
export const markSent = (id: string, admin: string) =>
  kv().set(`sent/${id}`, { at: new Date().toISOString(), by: admin } satisfies Stamp);

const ids = async (prefix: string) => new Set((await kv().list(prefix)).map((k) => k.slice(prefix.length)));
export const enteredIds = () => ids('in/');
export const sentIds = () => ids('sent/');
