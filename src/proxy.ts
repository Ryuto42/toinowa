import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { clientEnv } from '@/lib/shared/env.client';
import type { Database } from '@/lib/database/types';
import { roleFromClaims } from '@/lib/auth/claims';
import { isCrossSiteRequest } from '@/lib/api/origin';
import { contentSecurityPolicy } from '@/lib/security/csp';

const protectedPrefixes = ['/student', '/teacher', '/admin'];

function requiredRole(pathname: string): 'student' | 'teacher' | 'admin' | null {
  if (pathname.startsWith('/student')) return 'student';
  if (pathname.startsWith('/teacher')) return 'teacher';
  if (pathname.startsWith('/admin')) return 'admin';
  return null;
}

function homeFor(role: 'student' | 'teacher' | 'admin'): string {
  return role === 'student' ? '/student/home' : role === 'teacher' ? '/teacher/dashboard' : '/admin/overview';
}

function isProtected(pathname: string): boolean {
  return (
    protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ||
    pathname.startsWith('/api/protected/')
  );
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  // JSON以外（multipart・本文なし）の状態変更APIもここで弾く。JSON本文は parseJson でも確かめる。
  if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && isCrossSiteRequest(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV !== 'production');
  // Next.js はリクエストヘッダの CSP から nonce を読み、自分のインラインスクリプトに付ける。
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  const supabase = createServerClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            request.cookies.set(name, value);
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Refresh the session and verify the JWT before applying the optimistic gate.
  const { data } = await supabase.auth.getClaims();
  const role = roleFromClaims(data?.claims?.app_role);
  if (data?.claims?.must_change_password === true && (isProtected(pathname) || pathname === '/login')) {
    return NextResponse.redirect(new URL('/change-password', request.url));
  }
  if (!isProtected(pathname)) return response;

  if (role === 'none') {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    const login = new URL('/login', request.url);
    login.searchParams.set('next', pathname);
    return NextResponse.redirect(login);
  }

  const needed = requiredRole(pathname);
  // 自分のロールの画面だけを通す。管理者にも先生の画面は出さない
  // （管理者が必要とする生徒情報・提出状況は /admin 側に用意してある）。
  const roleAllowed = needed === null || role === needed;
  if (!roleAllowed) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    return NextResponse.redirect(new URL(homeFor(role), request.url));
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mjs)$).*)'],
};
