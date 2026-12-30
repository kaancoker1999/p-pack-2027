// Kayıtlar kapalıyken: form kapalı; giriş kodları, kapı ve admin çalışır.
// Önce `npm run e2e` (kayıtlar açık sunucuda), sonra aynı klasörde REGISTRATION_OPEN olmadan başlatılan sunucuda bu test.
import { readFileSync } from 'node:fs';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3101';
const password = readFileSync('.env.local', 'utf8').match(/^E2E_ADMIN_PASSWORD=(.*)$/m)[1];
let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}`);
};
const send = (method, path, body, cookie) =>
  fetch(BASE + path, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
const text = async (path, cookie) => (await send('GET', path, undefined, cookie)).text();
const cookieOf = (r) => (r.headers.get('set-cookie') ?? '').split(';')[0];

for (const p of ['/', '/register']) {
  const html = await text(p);
  check(`${p}: "Kayıtlar kapandı", form yok`, html.includes('Kayıtlar kapandı') && !html.includes('<form') && !html.includes('href="/register"'));
}
const person = { firstName: 'Yeni', lastName: 'Kişi', phone: '0535 999 88 77', invitedBy: 'Kaan Çoker', locale: 'tr', consents: { age: true, kvkk: true }, website: '' };
check('doğrudan kayıt isteği reddedilir (403)', (await send('POST', '/api/register', person)).status === 403);

const admin = cookieOf(await send('POST', '/api/admin/login', { username: 'kaan', password }));
const panel = await text('/admin', admin);
check('admin paneli açılır, yeni kişi eklenmemiş', panel.includes('Çoker') && !panel.includes('5359998877'));
const codeOf = (name) => panel.slice(panel.indexOf(`\\"firstName\\":\\"${name}\\"`)).match(/\/kod\/([0-9a-f]{32})/)[1];
const code = codeOf('John');
const pass = await text(`/kod/${code}`);
check('önceden yollanan kodun sayfası ve QR açılır', pass.includes('<svg') && pass.includes('John'));
await send('DELETE', '/api/door', { code }, admin);
const scan = async (cookie) => (await (await send('POST', '/api/door', { code }, cookie)).json()).result;
check('admin okutur: girer, ikinci kez giremez', (await scan(admin)) === 'OK' && (await scan(admin)) === 'USED');
check('admin kapı ekranı açılır', (await send('GET', '/admin/kapi', undefined, admin)).status === 200);
const staff = cookieOf(await send('GET', panel.match(/\/kapi\/ac\/[0-9a-f]{32}/)[0]));
check('kapı görevlisi linki ve okutması çalışır', !(await text('/kapi', staff)).includes('Kapı ekranı kapalı') && (await scan(staff)) === 'USED');
console.log(failed ? `\n❌ ${failed} başarısız` : '\n✅ hepsi geçti');
process.exit(failed ? 1 : 0);
