'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { todaysPrice } from '@/lib/format';

type Guest = { code: string; name: string; invitedBy: string; paid: boolean; inside: boolean };
type Result =
  | { result: 'OK' | 'UNPAID'; code: string; name: string; invitedBy: string }
  | { result: 'USED'; code: string; name: string; invitedBy: string; at: string | null; by: string | null }
  | { result: 'INVALID' }
  | { result: 'ERROR' };

/** Kamera aynı QR'ı görmeye devam ederken ikinci kez okutulmuş sayılmasın */
const SAME_CODE_MS = 3000;
const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
const time = (iso: string) =>
  new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Istanbul' }).format(new Date(iso));
/** QR'da sitenin linki yazar; kod linkin sonundadır. */
const codeOf = (text: string) => text.match(/\/kod\/([0-9a-f]{32})\/?$/i)?.[1] ?? text.trim().slice(0, 200);

const LOOK = {
  OK: { bg: 'bg-emerald-600', icon: '✓', title: 'GİREBİLİR' },
  USED: { bg: 'bg-red-700', icon: '✕', title: 'ZATEN GİRDİ' },
  INVALID: { bg: 'bg-red-700', icon: '✕', title: 'GEÇERSİZ KOD' },
  UNPAID: { bg: 'bg-amber-600', icon: '!', title: 'ÖDEME YOK' },
  ERROR: { bg: 'bg-neutral-800', icon: '!', title: 'BAĞLANTI HATASI' },
} as const;

/** staff: kapı görevlisi. Kapıda ödemeyi işaretler; giriş geri alamaz, admin paneline gidemez. */
export default function DoorScanner({ staff = false }: { staff?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const lock = useRef(false);
  const last = useRef({ code: '', at: 0 });
  const [guests, setGuests] = useState<Guest[] | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [adding, setAdding] = useState(false);
  const [person, setPerson] = useState({ firstName: '', lastName: '' });
  const [checking, setChecking] = useState(false);
  const [q, setQ] = useState('');
  const [camera, setCamera] = useState<'starting' | 'on' | 'error'>('starting');
  const [cameraRun, setCameraRun] = useState(0);

  const call = useCallback(async (method: 'GET' | 'POST' | 'DELETE', body?: object, path = '') => {
    const res = await fetch(`/api/door${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) {
      window.location.assign(staff ? '/kapi' : '/admin/login?next=/admin/kapi');
      throw new Error('401');
    }
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }, [staff]);

  const refresh = useCallback(async () => {
    try {
      setGuests((await call('GET')).guests);
    } catch {
      /* bir sonraki turda yenilenir */
    }
  }, [call]);

  // Diğer telefonlarla sayı eşit kalsın
  useEffect(() => {
    void refresh();
    const id = setInterval(() => document.visibilityState === 'visible' && void refresh(), 20_000);
    return () => clearInterval(id);
  }, [refresh]);

  const dismiss = useCallback(() => {
    last.current.at = Date.now();
    lock.current = false;
    setResult(null);
  }, []);

  const submit = useCallback(
    async (code: string, payment?: 'cash' | 'iban') => {
      lock.current = true;
      setChecking(true);
      try {
        const r: Result = await call('POST', { code, payment });
        setResult(r);
        if (r.result === 'OK' || r.result === 'USED') {
          setGuests((g) => g && g.map((x) => (x.code === r.code ? { ...x, inside: true, paid: true } : x)));
          setQ('');
        }
        navigator.vibrate?.(r.result === 'OK' ? 80 : [120, 80, 120]);
      } catch {
        setResult({ result: 'ERROR' });
      } finally {
        setChecking(false);
      }
    },
    [call],
  );

  const nameOk = [person.firstName, person.lastName].every((s) => /^[\p{L}\p{M}'’.\- ]{2,50}$/u.test(s.trim()));
  const closeForm = () => {
    setAdding(false);
    setPerson({ firstName: '', lastName: '' });
    lock.current = false;
  };
  async function addPerson(payment: 'cash' | 'iban') {
    const name = `${person.firstName.trim()} ${person.lastName.trim()}`;
    const same = guests?.find((g) => fold(g.name) === fold(name));
    if (same && !confirm(`${same.name} listede zaten var (${same.inside ? 'içeride' : same.paid ? 'ödedi' : 'ödemedi'}).\nYine de yeni kişi olarak eklensin mi?`)) return;
    setChecking(true);
    try {
      const r: Result = await call('POST', { ...person, payment }, '/new');
      closeForm();
      lock.current = true;
      setResult(r);
      void refresh();
    } catch {
      // Yanıt gelmediyse kayıt yine de açılmış olabilir: iki kez eklenmesin
      await refresh();
      alert('Bağlantı hatası. Tekrar eklemeden önce ismi listede arayın.');
    } finally {
      setChecking(false);
    }
  }

  // Yeşil ekran kendiliğinden kapanır; diğerlerinde kapıdaki kişinin dokunması beklenir.
  useEffect(() => {
    if (result?.result !== 'OK') return;
    const id = setTimeout(dismiss, 3500);
    return () => clearTimeout(id);
  }, [result, dismiss]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    setCamera('starting');
    (async () => {
      try {
        const [{ default: jsQR }, s] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          }),
        ]);
        stream = s;
        const v = video.current;
        if (stopped || !v) return s.getTracks().forEach((t) => t.stop());
        v.srcObject = s;
        await v.play();
        setCamera('on');
        const size = 560;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const tick = () => {
          if (stopped) return;
          if (!lock.current && v.readyState >= 2 && v.videoWidth) {
            const side = Math.min(v.videoWidth, v.videoHeight);
            ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, size, size);
            const found = jsQR(ctx.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' });
            if (found?.data) {
              const code = codeOf(found.data);
              const now = Date.now();
              const same = code === last.current.code && now - last.current.at < SAME_CODE_MS;
              last.current = { code, at: now };
              if (!same) void submit(code);
            }
          }
          timer = setTimeout(tick, 120);
        };
        tick();
      } catch {
        if (!stopped) setCamera('error');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [submit, cameraRun]);

  // Telefon kilitlenip açılınca bazı tarayıcılarda görüntü donar: kamerayı yeniden başlat
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      setCameraRun((n) => n + 1);
      void refresh();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);

  const found = useMemo(() => {
    const needle = fold(q.trim());
    return needle.length < 2 || !guests ? [] : guests.filter((g) => fold(g.name).includes(needle)).slice(0, 20);
  }, [q, guests]);

  async function undo(g: Guest) {
    if (!confirm(`${g.name} girişi geri alınsın mı?\nKodu yeniden okutulabilir olur.`)) return;
    try {
      await call('DELETE', { code: g.code });
      last.current = { code: '', at: 0 };
      await refresh();
    } catch {
      alert('Geri alınamadı, tekrar deneyin.');
    }
  }

  const inside = guests?.filter((g) => g.inside).length;
  const paid = guests?.filter((g) => g.paid).length;
  const look = result && LOOK[result.result];

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col px-4 pb-8 pt-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="font-logo text-lg font-bold tracking-[0.15em] text-gold">Istanbul 2027</p>
          {staff ? (
            <p className="text-xs text-white/60">Kapı</p>
          ) : (
            <a href="/admin" className="text-xs text-white/60 underline underline-offset-4">
              ← Admin paneli
            </a>
          )}
        </div>
        <div className="rounded-2xl border border-gold/50 px-4 py-2 text-right">
          <p className="text-[11px] text-white/60">İçeride / ödeyen</p>
          <p className="font-display text-2xl font-bold tabular-nums" data-testid="count">
            {inside ?? '…'} <span className="text-white/50">/ {paid ?? '…'}</span>
          </p>
        </div>
      </header>

      <div className="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
        <video ref={video} muted playsInline autoPlay className="h-full w-full object-cover" />
        {camera === 'on' && <div className="pointer-events-none absolute inset-[14%] rounded-3xl border-4 border-white/70" />}
        {(camera !== 'on' || checking) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 p-6 text-center">
            {checking ? (
              <p className="text-lg font-semibold">Kontrol ediliyor…</p>
            ) : camera === 'starting' ? (
              <p>Kamera açılıyor…</p>
            ) : (
              <>
                <strong>Kamera açılamadı</strong>
                <span className="text-sm text-white/70">Tarayıcıya kamera izni verin ya da aşağıdan isimle arayın.</span>
                <button onClick={() => setCameraRun((n) => n + 1)} className="btn-gold">
                  Tekrar dene
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <p className="mt-2 text-center text-sm text-white/60">Misafirin QR kodunu çerçeveye getirin.</p>

      <label htmlFor="ara" className="label mt-6">
        Kodu yoksa isimle bul
      </label>
      <input id="ara" className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="İsim ya da soyad" autoComplete="off" autoCorrect="off" />
      {q.trim().length >= 2 && (
        <ul className="mt-3 divide-y divide-white/10">
          {found.length === 0 && <li className="py-3 text-sm text-white/60">{guests ? 'Listede yok.' : 'Liste yükleniyor…'}</li>}
          {found.map((g) => (
            <li key={g.code} className="flex items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium">{g.name}</p>
                <p className="text-xs text-white/60">
                  {g.invitedBy} · {g.inside ? 'içeride' : g.paid ? 'ödedi' : 'ödemedi'}
                </p>
              </div>
              {g.inside && staff ? (
                <span className="shrink-0 text-sm text-white/60">İçeride</span>
              ) : g.inside ? (
                <button onClick={() => undo(g)} className="shrink-0 rounded-full border border-white/25 px-4 py-2 text-sm">
                  Geri al
                </button>
              ) : (
                <button
                  onClick={() => submit(g.code)}
                  disabled={checking}
                  className="shrink-0 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold disabled:opacity-50"
                >
                  İçeri al
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <button
        onClick={() => {
          lock.current = true;
          setAdding(true);
        }}
        className="btn-gold mt-6 w-full"
      >
        Listede yok, yeni kişi ekle
      </button>

      {adding && (
        <div role="dialog" aria-label="Yeni kişi" className="fixed inset-0 z-40 overflow-y-auto bg-ink px-4 pb-8 pt-6">
          <div className="mx-auto max-w-md">
            <h2 className="text-2xl font-bold">Yeni kişi</h2>
            {todaysPrice('tr') && (
              <p className="mt-1 text-lg">
                Ücret: {todaysPrice('tr')} / {todaysPrice('en')}
              </p>
            )}
            <label htmlFor="yeni-isim" className="label mt-6">
              İsim
            </label>
            <input id="yeni-isim" className="field" value={person.firstName} onChange={(e) => setPerson((p) => ({ ...p, firstName: e.target.value }))} autoComplete="off" autoCapitalize="words" />
            <label htmlFor="yeni-soyad" className="label mt-4">
              Soyad
            </label>
            <input id="yeni-soyad" className="field" value={person.lastName} onChange={(e) => setPerson((p) => ({ ...p, lastName: e.target.value }))} autoComplete="off" autoCapitalize="words" />
            <div className="mt-8 flex flex-col gap-3">
              <button disabled={!nameOk || checking} onClick={() => addPerson('cash')} className="rounded-full bg-emerald-600 px-6 py-4 font-semibold disabled:opacity-40">
                Nakit aldım, içeri al
              </button>
              <button disabled={!nameOk || checking} onClick={() => addPerson('iban')} className="rounded-full bg-sky-700 px-6 py-4 font-semibold disabled:opacity-40">
                IBAN yolladı, içeri al
              </button>
              <button disabled={checking} onClick={closeForm} className="rounded-full border border-white/30 px-6 py-4">
                Vazgeç
              </button>
            </div>
          </div>
        </div>
      )}

      {result && look && (
        <div role="alertdialog" aria-label={look.title} className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-center ${look.bg}`}>
          <span className="text-8xl font-bold leading-none">{look.icon}</span>
          <span className="text-4xl font-extrabold">{look.title}</span>
          {'name' in result && (
            <span className="text-3xl font-semibold">
              {result.name}
              <span className="mt-1 block text-lg font-normal">Referans: {result.invitedBy}</span>
            </span>
          )}
          {result.result === 'USED' && result.at && (
            <span className="text-xl">
              Saat {time(result.at)}, okutan: {result.by}
            </span>
          )}
          {result.result === 'INVALID' && <span className="text-lg">Bu kod listede yok. İsimle arayın.</span>}
          {result.result === 'ERROR' && <span className="text-lg">İnterneti kontrol edip tekrar okutun.</span>}
          {result.result === 'UNPAID' && todaysPrice('tr') && (
            <span className="text-2xl font-bold">
              Ücret: {todaysPrice('tr')} / {todaysPrice('en')}
            </span>
          )}
          {result.result === 'UNPAID' && (
            <div className="mt-2 flex w-full max-w-xs flex-col gap-3">
              <button disabled={checking} onClick={() => submit(result.code, 'cash')} className="rounded-full bg-white px-6 py-4 font-semibold text-black disabled:opacity-50">
                Nakit aldım, içeri al
              </button>
              <button disabled={checking} onClick={() => submit(result.code, 'iban')} className="rounded-full bg-white px-6 py-4 font-semibold text-black disabled:opacity-50">
                IBAN yolladı, içeri al
              </button>
            </div>
          )}
          <button
            onClick={() => {
              dismiss();
              if (result.result === 'ERROR') last.current = { code: '', at: 0 };
            }}
            className="mt-4 rounded-full border-2 border-white px-8 py-3 font-semibold"
          >
            {result.result === 'UNPAID' ? 'İçeri alma' : 'Sıradaki'}
          </button>
        </div>
      )}
    </main>
  );
}
