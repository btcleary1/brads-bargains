// Weekly guardrail review counts for the Guardrail Agent (Cleary suite guardrail baseline): per day, how
// many typed searches and coach requests went through, how many were refused by each guardrail rule, and
// how many saved fields were refused or saved while the purpose check was down. COUNTS ONLY: no text,
// names or search terms are stored. One small file per day; files older than REVIEW_DAYS are removed.
// Read only through /api/ops/chat-review, which accepts only this repo's chat-review.yml workflow.
import { r2Del, r2Get, r2Put } from './r2';

export const REVIEW_DAYS = 14;
type Day = { answered: number; flagged: Record<string, number> };

const dayKey = (d: Date) => `deal-wiz/_ops/guardrail-review/${d.toISOString().slice(0, 10)}.json`;

// where: 'deals', 'stale-coach' or a saved-field name; flag: the rule that refused it (none = let through;
// 'saved-unchecked' = saved while the purpose check was down).
export async function recordReview(where: string, flag?: string): Promise<void> {
  if (!process.env.R2_BUCKET) return;
  try {
    const now = new Date();
    const k = dayKey(now);
    const day = (await r2Get<Day>(k)) || { answered: 0, flagged: {} };
    if (flag) {
      const name = `${where}:${flag}`.slice(0, 60);
      day.flagged[name] = (day.flagged[name] || 0) + 1;
    } else day.answered += 1;
    await r2Put(k, JSON.stringify(day));
    await r2Del(dayKey(new Date(now.getTime() - (REVIEW_DAYS + 1) * 86_400_000))).catch(() => {});
  } catch {
    // best-effort: never blocks a search or a save
  }
}

export async function readReview(days: number) {
  const out: { day: string; answered: number; flagged: Record<string, number> }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86_400_000);
    const rec = await r2Get<Day>(dayKey(d)).catch(() => null);
    if (rec) out.push({ day: d.toISOString().slice(0, 10), answered: rec.answered, flagged: rec.flagged });
  }
  return out;
}
