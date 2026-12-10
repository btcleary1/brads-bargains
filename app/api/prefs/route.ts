import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/session';
import { getUserPrefs, saveUserPrefs } from '@/lib/tracker-data';
import { newStrings, screen, screenSaved } from '@/lib/guardrails';
import { recordReview } from '@/lib/review-log';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const prefs = await getUserPrefs(session.userId);
  return NextResponse.json(prefs);
}

export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await req.json();
    if (body.notificationEmail !== undefined) {
      const email = String(body.notificationEmail).trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: 'Invalid notification email format.' }, { status: 400 });
      }
      body.notificationEmail = email || undefined;
    }
    const current = await getUserPrefs(session.userId);
    // Keywords people exclude ("fake rolex") name the very things they want to avoid, so those topics are fine here.
    const refused = newStrings(body, current).map((t) => ({ t, r: screenSaved(t, ['counterfeit', 'marketplace']) })).find((x) => !x.r.ok);
    if (refused && !refused.r.ok) {
      await recordReview('prefs', screen(refused.t)?.flag ?? 'refused');
      return NextResponse.json({ error: refused.r.error }, { status: 400 });
    }
    const updated = { ...current, ...body };
    await saveUserPrefs(session.userId, updated);
    return NextResponse.json({ success: true, prefs: updated });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
