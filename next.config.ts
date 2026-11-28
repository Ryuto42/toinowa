import type { NextConfig } from "next";

/**
 * 全レスポンスに付ける防御ヘッダ。
 *
 * 生徒の学習記録を扱うので、埋め込み（クリックジャッキング）と参照元の漏れは塞いでおく。
 * CSP はリクエストごとの nonce が要るので proxy.ts（src/lib/security/csp.ts）で付ける。
 */
const nextConfig: NextConfig = {
  // サーバの実装を名乗らない。
  poweredByHeader: false,
  // 開発時の丸いバッジを出さない。ガイド用の画面写真に写り込むため。
  devIndicators: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        // 音声入力で自オリジンのみマイクを使う。埋め込まれた第三者には渡さない。
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), interest-cohort=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      ],
    }];
  },
};

export default nextConfig;
