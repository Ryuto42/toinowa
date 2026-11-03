import { TenantSignupConfirm } from '@/components/tenant-signup-confirm';

type ConfirmPageProps = {
  searchParams: Promise<{ token_hash?: string | string[]; type?: string }>;
};

export default async function SignupConfirmPage({ searchParams }: ConfirmPageProps) {
  const params = await searchParams;
  const tokenHash = Array.isArray(params.token_hash) ? params.token_hash[0] : params.token_hash;
  return <TenantSignupConfirm tokenHash={params.type === 'invite' && tokenHash ? tokenHash : null} />;
}
