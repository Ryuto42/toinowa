import { z } from 'zod';
import { createClient as createAuthClient } from '@supabase/supabase-js';
import { adminDb } from '@/lib/database/admin';
import { clientEnv } from '@/lib/shared/env.client';
import { generateInitialPassword } from '@/lib/auth/student-credentials';
import { RESERVED_TENANT_CODES, tenantCodeSchema } from '@/lib/auth/tenant-signup';
import { recordAudit } from '@/lib/security/audit';
import { json, parseJson, ApiInputError, routeError, traceIdFrom } from '@/lib/api/http';

/**
 * 確認メールのリンクを踏んだあとに、所属と管理者アカウントを作る。
 *
 * ここに来た時点でメールアドレスの到達は確認できている。
 * 初期パスワードはこの応答でしか返さない（以後は取り出せない）。
 */

const confirmSchema = z.object({ tokenHash: z.string().min(1).max(512) });

const INVALID_LINK = '確認リンクが無効か、期限が切れています。お手数ですが、もう一度申請してください。';

export async function POST(request: Request) {
  let authUserId: string | null = null;
  try {
    const body = await parseJson(request, confirmSchema);
    const db = adminDb();

    const verifier = createAuthClient(clientEnv.NEXT_PUBLIC_SUPABASE_URL, clientEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const verified = await verifier.auth.verifyOtp({ token_hash: body.tokenHash, type: 'invite' });
    const user = verified.data.user;
    if (verified.error || !user?.email) throw new ApiInputError(INVALID_LINK);
    // 確認に使ったセッションは使わない。ログインは初期パスワードで改めて行う。
    await verifier.auth.signOut({ scope: 'local' }).catch(() => undefined);

    const code = tenantCodeSchema.safeParse(user.app_metadata?.signup_code);
    if (!code.success || RESERVED_TENANT_CODES.has(code.data)) throw new ApiInputError(INVALID_LINK);
    const existing = await db.from('users').select('id').eq('id', user.id).maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data) throw new ApiInputError('この申請はすでに完了しています。ログイン画面からログインしてください。');

    const email = user.email.toLowerCase();
    authUserId = user.id;
    const initialPassword = generateInitialPassword();
    const updated = await db.auth.admin.updateUserById(user.id, { password: initialPassword });
    if (updated.error) throw new Error(updated.error.message);

    const provisioned = await db.rpc('provision_tenant', {
      p_code: code.data,
      p_name: code.data,
      p_admin_id: user.id,
      p_admin_email: email,
    });
    if (provisioned.error) {
      // 申請から確認までの間に、同じコードが使われた場合もここに来る。
      throw provisioned.error.message.includes('code_taken')
        ? new ApiInputError('申請した所属コードは、確認までの間に使われました。別のコードでもう一度申請してください。')
        : new Error(provisioned.error.message);
    }

    const tenantId = provisioned.data as string;
    // ここから先で失敗しても所属は出来ている。認証ユーザーを消してはいけない。
    authUserId = null;
    recordAudit({
      tenantId,
      actorId: user.id,
      actorRole: 'admin',
      actorKind: 'system',
      action: 'tenant.signup',
      resourceType: 'tenant',
      resourceId: tenantId,
      result: 'allow',
      detail: { code: code.data, email },
      traceId: traceIdFrom(request),
    });

    return json({ code: code.data, email, initialPassword });
  } catch (error) {
    // 所属を作れなかった認証ユーザーを残さない。残すと、そのアドレスで二度と申請できなくなる。
    if (authUserId) await adminDb().auth.admin.deleteUser(authUserId).catch(() => undefined);
    return routeError(error);
  }
}
