import { z } from 'zod';
import { after } from 'next/server';
import { adminDb } from '@/lib/database/admin';
import { serverEnv } from '@/lib/shared/env.server';
import { RESERVED_TENANT_CODES, tenantCodeSchema } from '@/lib/auth/tenant-signup';
import { clientAddress } from '@/lib/api/origin';
import { json, parseJson, ApiInputError, TooManyRequests, routeError } from '@/lib/api/http';

/**
 * ログイン画面からの所属の新規申請。**認証なしで呼べる唯一の作成系API**。
 *
 * ここでは確認メール（Supabase Auth の招待メール）を送るだけで、所属は作らない。
 * 所属と管理者は、メールのリンクから /api/tenants/signup/confirm を呼んだときに作る。
 *
 * 応答は成否によらず同じ文面・同じ速さで返す。メールの登録有無や
 * 所属コードの使用有無を、申請の結果から見分けられないようにするため。
 * 実際の送信は応答のあと（after）で行う。
 *
 * 入口の絞り込み:
 *   1. 同じIPからの申請回数（10分で3件）
 *   2. 同じメールアドレスへの申請回数（10分で2件）
 *   3. 予約語のコードを拒否
 */

const MAX_PER_ADDRESS = 3;
const MAX_PER_EMAIL = 2;

const signupSchema = z.object({
  email: z.email('メールアドレスの形式が正しくありません').max(254),
  code: tenantCodeSchema,
});

async function sendConfirmation(email: string, code: string) {
  const db = adminDb();
  const available = await db.rpc('school_code_available', { p_code: code });
  if (available.error) throw new Error(available.error.message);
  if (available.data === false) return;

  // 登録済みのアドレスはここでエラーになり、何も送られない。
  const invited = await db.auth.admin.inviteUserByEmail(email, {
    redirectTo: new URL('/signup/confirm', serverEnv.APP_BASE_URL).toString(),
  });
  if (invited.error || !invited.data.user) return;
  // 申請したコードは利用者が書き換えられない app_metadata に置く。
  // 同じアドレスで申請し直したときは、最後のコードで上書きされる。
  const stored = await db.auth.admin.updateUserById(invited.data.user.id, { app_metadata: { signup_code: code } });
  if (stored.error) throw new Error(stored.error.message);
}

export async function POST(request: Request) {
  try {
    const body = await parseJson(request, signupSchema);
    const email = body.email.trim().toLowerCase();
    const db = adminDb();

    // 成否によらず1回として数える。申請を試みた回数そのものを抑えたい。
    const [byAddress, byEmail] = await Promise.all([
      db.rpc('register_login_attempt', { p_key: `signup-ip:${clientAddress(request)}`, p_success: false }),
      db.rpc('register_login_attempt', { p_key: `signup-mail:${email}`, p_success: false }),
    ]);
    if (byAddress.error || byEmail.error) throw new Error('申請を受け付けられませんでした');
    if (Number(byAddress.data ?? 0) > MAX_PER_ADDRESS || Number(byEmail.data ?? 0) > MAX_PER_EMAIL) {
      throw new TooManyRequests('申請が続いたため、しばらく受け付けられません。10分ほど待ってからお試しください。');
    }

    if (RESERVED_TENANT_CODES.has(body.code)) throw new ApiInputError('この所属コードは使えません。別のコードを入力してください。');

    after(() => sendConfirmation(email, body.code).catch((error) => {
      console.error('[signup] 確認メールを送れませんでした:', error instanceof Error ? error.message : error);
    }));
    return json({ ok: true });
  } catch (error) {
    return routeError(error);
  }
}
