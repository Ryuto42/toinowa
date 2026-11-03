-- 監査で見つかった権限の広すぎる箇所をまとめて絞る。

-- ── 1. 既定の DML 権限を外し、アプリが利用者の JWT で書く分だけを付け直す ──
-- Supabase の初期状態では public の全テーブルに insert/update/delete が当たっている。
-- RLS が最後の砦になっているだけで、ポリシーの書き漏れがそのまま書き込みの穴になる。
-- 書き込みは基本的に API（service role）経由なので、利用者の JWT で書く経路だけを残す。
--   lessons / assignments … 先生の授業・課題作成（src/app/api/lessons, assignments）
--   student_profiles      … 生徒の設定変更（src/app/api/settings）の4列だけ
--   notifications         … 既読化（read_at）だけ
--   push_subscriptions    … 自分の購読の削除だけ。登録は API が service role で行う
--   teacher_questions     … 生徒の質問と、担当の先生の回答
-- answers の INSERT は撤回する。提出は API（service role）だけが書く。
-- REVOKE はテーブル単位の権限と一緒に列単位の権限も外すので、列単位はこの後で付け直す。
revoke insert, update, delete on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete on tables from anon, authenticated;

grant insert on table public.lessons to authenticated;
grant update (title, taught_at, objectives, status) on table public.lessons to authenticated;
grant insert on table public.assignments to authenticated;
grant update (daily_time_limit_min, learning_preferences, notification_settings, consent_status)
  on table public.student_profiles to authenticated;
grant update (read_at) on table public.notifications to authenticated;
grant delete on table public.push_subscriptions to authenticated;
grant insert on table public.teacher_questions to authenticated;
grant update (answer_body, answered_by, answered_at) on table public.teacher_questions to authenticated;

grant select, insert, update, delete on table public.push_subscriptions to service_role;

-- ── 2. 先生の回答は担当生徒の質問だけ ─────────────────────────
-- これまでは同じテナントの先生なら誰の質問にも回答（上書き）できた。
-- 回答者は自分としてしか記録できないようにする。
drop policy if exists teacher_questions_teacher_update on public.teacher_questions;
create policy teacher_questions_teacher_update on public.teacher_questions for update to authenticated
  using (
    tenant_id = private.current_tenant()
    and (
      private.current_role() = 'admin'
      or (private.current_role() = 'teacher' and private.teaches_student(student_id))
    )
  )
  with check (
    tenant_id = private.current_tenant()
    and answered_by = auth.uid()
    and (
      private.current_role() = 'admin'
      or (private.current_role() = 'teacher' and private.teaches_student(student_id))
    )
  );

-- ── 3. お知らせの書き込みは担当クラスだけ ─────────────────────
-- `for all` の USING は SELECT にも効くので、担当外クラスの下書きまで読めていた。
drop policy if exists announcements_teacher_write on public.announcements;
create policy announcements_teacher_write on public.announcements for all to authenticated
  using (
    tenant_id = private.current_tenant()
    and (
      private.current_role() = 'admin'
      or (private.current_role() = 'teacher' and classroom_id in (select private.my_classrooms()))
    )
  )
  with check (
    tenant_id = private.current_tenant()
    and (
      private.current_role() = 'admin'
      or (private.current_role() = 'teacher' and classroom_id in (select private.my_classrooms()))
    )
  );

-- ── 4. PUBLIC に残っていた関数の実行権 ───────────────────────
-- anon / authenticated からは外していたが、PUBLIC 経由で誰でも実行できた。
revoke all on function public.claim_jobs(int, int) from public, anon, authenticated;
grant execute on function public.claim_jobs(int, int) to service_role;

-- 教材検索はアプリから使っていないので消す。
-- vector 型のスキーマに依存しないよう、名前で引いて消す。
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('match_material_chunks', 'search_material_chunks_text')
  loop
    execute format('drop function %s', f);
  end loop;
end $$;

-- ── 5. 全テナント合計の本日のAI利用額 ───────────────────────
-- 所属は誰でも作れるので、所属ごとの上限だけでは束ねて使い切られる。
create or replace function public.today_total_ai_spend()
returns numeric
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(spent_usd), 0)
  from public.ai_budget_ledger
  where scope = 'tenant'
    and day = (now() at time zone 'Asia/Tokyo')::date;
$$;
revoke all on function public.today_total_ai_spend() from public, anon, authenticated;
grant execute on function public.today_total_ai_spend() to service_role;
