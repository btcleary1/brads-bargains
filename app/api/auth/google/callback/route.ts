import { NextRequest, NextResponse } from 'next/server';
import { getUserByEmail, createUser, userCount, markGoogleAuth, incrementLoginCount } from '@/lib/users';
import { setSessionCookie } from '@/lib/session';
import { logAudit, getClientIp } from '@/lib/audit';
import { TERMS_OK_COOKIE } from '@/lib/legal';
import { googleConfig, tokenErrorCode } from '@/lib/google-config';

export const runtime = 'nodejs';

const CFG = googleConfig();
const APP_URL = CFG.ok ? CFG.appUrl : 'https://brads-bargains.vercel.app';

class GoogleTokenError extends Error {
  constructor(public code: string, body: string) {
    super(`Google token exchange failed: ${body}`);
  }
}

async function exchangeCodeForTokens(code: string): Promise<{ access_token: string; id_token: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    signal: AbortSignal.timeout(10_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: CFG.ok ? CFG.clientId : '',
      client_secret: CFG.ok ? CFG.secret : '',
      redirect_uri: `${APP_URL}/api/auth/google/callback`,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new GoogleTokenError(tokenErrorCode(text), text);
  }
  return res.json();
}

async function getGoogleUserInfo(accessToken: string): Promise<{ email: string; name: string; sub: string }> {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Failed to fetch Google user info');
  return res.json();
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code');
  const error = req.nextUrl.searchParams.get('error');
  const state = req.nextUrl.searchParams.get('state') ?? '';
  const safeRedirect = state.startsWith('/') && !state.startsWith('//') ? state : '';

  if (error || !code) {
    return NextResponse.redirect(`${APP_URL}/login?error=google_cancelled`);
  }
  if (!CFG.ok) return NextResponse.redirect(`${APP_URL}/login?error=${CFG.error}`);

  try {
    const { access_token } = await exchangeCodeForTokens(code);
    const googleUser = await getGoogleUserInfo(access_token);

    const ip = getClientIp(req);
    let user = await getUserByEmail(googleUser.email);

    if (!user) {
      // New user: only create the account if they ticked the Terms/Privacy box on the sign-up page.
      if (req.cookies.get(TERMS_OK_COOKIE)?.value !== '1') {
        return NextResponse.redirect(`${APP_URL}/register?error=agree_first`);
      }
      // Create account automatically (no password needed)
      const count = await userCount();
      const role = count === 0 ? 'admin' : 'user';
      // Use a random placeholder password — they'll never use it (Google auth only)
      const { randomBytes } = await import('crypto');
      const placeholderPassword = randomBytes(32).toString('hex');
      user = await createUser(googleUser.email, googleUser.name || googleUser.email.split('@')[0], placeholderPassword, role);
      logAudit({ timestamp: new Date().toISOString(), userId: user.userId, email: user.email, action: 'register', ip, details: 'google_oauth' });
    } else {
      logAudit({ timestamp: new Date().toISOString(), userId: user.userId, email: user.email, action: 'login_success', ip, details: 'google_oauth' });
    }
    // Track login for both new and returning Google users
    await incrementLoginCount(user.userId);

    // Stamp googleAuth flag so settings page can hide password section
    await markGoogleAuth(user.userId);

    const safeName = user.name.replace(/[^\u0000-\u00FF]/g, '').trim() || user.email;
    const loginDest = safeRedirect
      ? `${APP_URL}/login?setup-passkey=1&redirect=${encodeURIComponent(safeRedirect)}`
      : `${APP_URL}/login?setup-passkey=1`;
    const res = NextResponse.redirect(loginDest);
    res.cookies.set(TERMS_OK_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth/google', maxAge: 0 });
    setSessionCookie(res, {
      userId: user.userId,
      email: user.email,
      name: safeName,
      role: user.role,
    });
    return res;
  } catch (err) {
    console.error('Google OAuth error:', err);
    return NextResponse.redirect(`${APP_URL}/login?error=${err instanceof GoogleTokenError ? err.code : 'google_failed'}`);
  }
}
