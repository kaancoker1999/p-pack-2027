import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { isDoorToken } from '@/lib/pass';
import { DOOR_COOKIE, DOOR_HOURS, createSessionToken, sessionCookieOptions } from '@/lib/session';

export const runtime = 'nodejs';

/** Kapı görevlisinin özel linki: oturumu açar ve okutma ekranına götürür. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (isDoorToken((await params).token)) {
    const token = await createSessionToken({ user: 'kapı', role: 'door' }, DOOR_HOURS);
    (await cookies()).set(DOOR_COOKIE, token, { ...sessionCookieOptions, maxAge: DOOR_HOURS * 3600 });
  }
  return new NextResponse(null, { status: 303, headers: { Location: '/kapi', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
