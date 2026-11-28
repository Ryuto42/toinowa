'use client';

import { useState } from 'react';
import { IssuedCredentials, type Issued } from '@/components/tenant-signup';

/**
 * 確認メールのリンク先。
 *
 * 開いただけでは作成しない。メールの安全確認がリンクを先読みすると、
 * 本人が開く前に確認が済んでしまい、初期パスワードを受け取れなくなるため。
 */
export function TenantSignupConfirm({ tokenHash }: { tokenHash: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(tokenHash ? null : '確認リンクが正しくありません。メールのリンクをもう一度開いてください。');
  const [issued, setIssued] = useState<Issued | null>(null);

  async function confirm() {
    if (!tokenHash) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/tenants/signup/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tokenHash }),
      });
      const result = await response.json() as Partial<Issued> & { message?: string };
      if (!response.ok || !result.initialPassword) {
        setError(result.message ?? '所属を作成できませんでした。もう一度申請してください。');
        return;
      }
      setIssued(result as Issued);
    } catch {
      setError('通信に失敗しました。時間を置いてもう一度お試しください。');
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-5">
    <section className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-sm">
      {issued ? <IssuedCredentials issued={issued} onDone={() => window.location.assign('/login')} /> : <>
        <h1 className="text-2xl font-bold">所属の作成</h1>
        <p className="mt-3 text-sm leading-7 text-slate-600">メールアドレスを確認しました。下のボタンを押すと所属と管理者アカウントが作成され、初期パスワードが表示されます。</p>
        {error ? <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm font-bold text-rose-700">{error}</p> : null}
        <button type="button" onClick={confirm} disabled={busy || !tokenHash}
          className="mt-5 h-12 w-full rounded-xl bg-emerald-700 font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-50">
          {busy ? '作成中…' : '所属を作成する'}
        </button>
      </>}
    </section>
  </main>;
}
