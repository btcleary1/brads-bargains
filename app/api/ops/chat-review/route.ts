import { NextRequest, NextResponse } from 'next/server';
import { isGitHubWorkflow } from '@/lib/cron-auth';
import { readReview, REVIEW_DAYS } from '@/lib/review-log';

// Weekly guardrail review data for the Guardrail Agent: the last 7 days of counts (let through, and
// refusals by rule). No text, names or search terms. Only this repo's chat-review.yml workflow on main
// may call it (GitHub-signed token, no shared password). Modeled on Cleary Health's /api/ops/chat-review.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!(await isGitHubWorkflow(req, 'chat-review.yml'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const days = Math.min(REVIEW_DAYS, Math.max(1, Number(req.nextUrl.searchParams.get('days')) || 7));
  try {
    const perDay = await readReview(days);
    const answered = perDay.reduce((n, d) => n + d.answered, 0);
    const flagged = perDay.reduce<Record<string, number>>((m, d) => {
      for (const [k, v] of Object.entries(d.flagged)) m[k] = (m[k] || 0) + v;
      return m;
    }, {});
    return NextResponse.json({ days, answered, flagged, perDay });
  } catch {
    return NextResponse.json({ error: 'Review data unavailable.' }, { status: 500 });
  }
}
