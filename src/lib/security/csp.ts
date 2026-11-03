/**
 * 全ページに付ける CSP。proxy.ts がリクエストごとの nonce を入れて呼ぶ。
 *
 * script-src は nonce だけを信頼する（'unsafe-inline' は使わない）。Next.js は
 * リクエストヘッダの CSP から nonce を読み取り、自分のインラインスクリプトに付ける。
 * 'strict-dynamic' で、nonce 付きスクリプトが読み込むチャンクも許可される。
 *
 * 'unsafe-eval' は開発時のみ。HMR が eval を使う。
 * 本番で唯一の候補だった pdf.js は v6 で eval を使わなくなっており
 * （build/pdf.mjs・pdf.worker.mjs に new Function / eval なし）、実際に不要だった。
 */
export function contentSecurityPolicy(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // Google Fonts（Material Symbols）
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    // Supabase（認証・DB・Realtime）
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "frame-src 'none'",
    "upgrade-insecure-requests",
  ].join('; ');
}
