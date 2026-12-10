import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest, clearSessionCookie } from '@/lib/session';
import { deleteUser } from '@/lib/users';
import { r2Del, r2Get, r2Put } from '@/lib/r2';
import { deleteCredentialsForUser } from '@/lib/webauthn-store';
import { logAudit, getClientIp } from '@/lib/audit';

export const runtime = 'nodejs';

const USER_BLOBS = (userId: string) => [
  `deal-wiz/${userId}/deals.json`,
  `deal-wiz/${userId}/searches.json`,
  `deal-wiz/${userId}/prefs.json`,
  `deal-wiz/${userId}/ebay-tokens.json`,
  `deal-wiz/${userId}/deal-feedback.json`,
  `deal-wiz/digest-user-${userId}.json`,
];

export async function DELETE(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { userId, email } = session;

  // Delete all deal data blobs for this user (explicit paths — no list() needed)
  await r2Del(USER_BLOBS(userId));

  // Bug reports and ideas sit in one shared file with the sender's email: take this person's out.
  const feedback = await r2Get<{ userId: string }[]>('deal-wiz/feedback.json');
  if (feedback?.some(f => f.userId === userId)) {
    await r2Put('deal-wiz/feedback.json', JSON.stringify(feedback.filter(f => f.userId !== userId)));
  }

  // Delete WebAuthn credentials
  await deleteCredentialsForUser(userId);

  // Delete user record + remove from index
  await deleteUser(userId);

  logAudit({ timestamp: new Date().toISOString(), userId, email, action: 'account_deleted', ip: getClientIp(req) });

  const res = NextResponse.json({ success: true });
  clearSessionCookie(res);
  return res;
}
