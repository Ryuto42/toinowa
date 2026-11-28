import { z } from 'zod';
import { createClient } from '@/lib/database/server';
import { adminDb } from '@/lib/database/admin';
import { json, parseJson, ApiInputError } from '@/lib/api/http';
import { clientAddress } from '@/lib/api/origin';

const loginSchema = z.object({
  organizationCode: z.string().trim().min(1).max(32).optional(),
  schoolCode: z.string().trim().min(1).max(32).optional(),
  identifier: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(256),
}).refine(value => Boolean(value.organizationCode ?? value.schoolCode));

/**
 * 総当たり対策の上限（いずれも直近10分）。
 *
 * 「ID+IP」で厳しく止め、ID単体は多数のIPから狙われたときの歯止めとして緩めに置く。
 * ID単体を厳しくすると、他人がIDを打ち続けるだけで本人がログインできなくなる。
 * ID単体の失敗が続いたら、止める代わりに応答を段階的に遅らせる。
 */
const MAX_PER_IDENTIFIER_ADDRESS = 8;
const MAX_PER_IDENTIFIER = 40;
const MAX_PER_ADDRESS = 30;
const DELAY_AFTER_FAILURES = 5;
const MAX_DELAY_MS = 4_000;
/** 失敗の応答はこれより早く返さない。ユーザーの有無で処理時間に差が出ないようにする。 */
const MIN_FAILURE_MS = 900;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function POST(request: Request) {
  const started = performance.now();
  let body: z.infer<typeof loginSchema>;
  try {
    body = await parseJson(request, loginSchema, 16 * 1024);
  } catch (error) {
    const status = error instanceof ApiInputError ? error.status : 400;
    return json({ error: 'invalid_request' }, { status });
  }
  const supabase = await createClient();
  const db = adminDb();
  const code = body.organizationCode ?? body.schoolCode!;

  // 失敗が続いている間は、認証情報を確かめる前に断る。
  const identifierKey = `id:${code.toLowerCase()}:${body.identifier.toLowerCase()}`;
  const address = clientAddress(request);
  const pairKey = `idip:${code.toLowerCase()}:${body.identifier.toLowerCase()}:${address}`;
  const addressKey = `ip:${address}`;
  const [byIdentifier, byPair, byAddress] = await Promise.all([
    db.rpc('login_attempt_count', { p_key: identifierKey }),
    db.rpc('login_attempt_count', { p_key: pairKey }),
    db.rpc('login_attempt_count', { p_key: addressKey }),
  ]);
  const identifierFailures = Number(byIdentifier.data ?? 0);
  if (identifierFailures >= MAX_PER_IDENTIFIER || Number(byPair.data ?? 0) >= MAX_PER_IDENTIFIER_ADDRESS || Number(byAddress.data ?? 0) >= MAX_PER_ADDRESS) {
    return json({ error: 'too_many_attempts', message: '試行が続いたため、しばらくログインできません。10分ほど待ってからお試しください。' }, { status: 429 });
  }
  if (identifierFailures >= DELAY_AFTER_FAILURES) {
    await sleep(Math.min(MAX_DELAY_MS, 250 * 2 ** (identifierFailures - DELAY_AFTER_FAILURES)));
  }
  const fail = async () => {
    await Promise.all([
      db.rpc('register_login_attempt', { p_key: identifierKey, p_success: false }),
      db.rpc('register_login_attempt', { p_key: pairKey, p_success: false }),
      db.rpc('register_login_attempt', { p_key: addressKey, p_success: false }),
    ]);
    await sleep(MIN_FAILURE_MS - (performance.now() - started));
    return json({ error: 'invalid_credentials' }, { status: 401 });
  };

  // 学校コードの突き合わせはサーバー側で行う（anon から school_codes は読めない）。
  const school = await db.from('school_codes').select('tenant_id').eq('code', code).eq('active', true).maybeSingle();
  if (school.error || !school.data) return fail();
  // 所属内の登録情報で解決する。Authユーザー全件の列挙やユーザー編集可能なメタデータに依存しない。
  const identifier = body.identifier.toLowerCase();
  const registered = await db.from('users').select('id,role,must_change_password').eq('tenant_id', school.data.tenant_id).eq('status', 'active')
    .eq(identifier.includes('@') ? 'email' : 'login_identifier', identifier).maybeSingle();
  if (registered.error || !registered.data) return fail();
  const authUser = await db.auth.admin.getUserById(registered.data.id);
  if (authUser.error || !authUser.data.user.email) return fail();
  const signedIn = await supabase.auth.signInWithPassword({ email: authUser.data.user.email, password: body.password });
  if (signedIn.error) return fail();
  if (signedIn.data.user.id !== registered.data.id) {
    await supabase.auth.signOut();
    return fail();
  }
  // 消すのはこのIDの失敗だけ。IPの記録まで消すと、自分のアカウントへのログインを
  // 挟むたびに IP 単位の上限が戻り、他人のIDを試し放題になる。
  await Promise.all([
    db.rpc('register_login_attempt', { p_key: identifierKey, p_success: true }),
    db.rpc('register_login_attempt', { p_key: pairKey, p_success: true }),
  ]);
  const mustChangePassword = registered.data.must_change_password;
  const role = registered.data.role;
  const redirectTo = mustChangePassword ? '/change-password' : role === 'student' ? '/student/home' : role === 'teacher' ? '/teacher/dashboard' : '/admin/overview';
  return json({ ok: true, redirectTo, mustChangePassword, role });
}
