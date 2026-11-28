/**
 * 別サイトのページから送らされた状態変更リクエストか（CSRF対策）。
 *
 * ブラウザは状態変更のリクエストに Origin / Sec-Fetch-Site を必ず付け、ページ側からは偽れない。
 * どちらも無いのは pg_net の worker tick のような非ブラウザで、利用者の Cookie を持たないので通す。
 */
export function isCrossSiteRequest(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/**
 * 回数制限に使う接続元IP。
 *
 * x-forwarded-for の先頭は利用者が自由に書けるので使わない。
 * Vercel は x-real-ip を自分で付け直す（利用者の送った値は上書きされる）。
 * それ以外の環境では取れないので、全員を1つの鍵として数える（緩む方向には倒さない）。
 */
export function clientAddress(request: Request): string {
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}
