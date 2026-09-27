/**
 * Groq の無料枠で動かすときの決めごと。
 *
 * 無料枠の上限はAPIキー（組織）単位で、アプリ全体が共有する（2026-09 時点の公式表）。
 *   gpt-oss-120b / gpt-oss-20b / qwen3.8-27b … 各 30回/分・1,000回/日・8,000トークン/分・20万トークン/日
 *   whisper-large-v3 / -turbo              … 各 20回/分・2,000回/日・音声8時間/日
 * 上限はモデルごとに別勘定なので、120b が詰まったら 20b へ逃がすと枠が倍になる。
 */
export const GROQ_MODELS = {
  text: 'openai/gpt-oss-120b',
  /** 120b の枠が尽きたときの退避先。別勘定の枠を持つ */
  textSpare: 'openai/gpt-oss-20b',
  /** Groq で画像を受けられるのはこれだけ。1回3枚まで、1枚2,048トークンで数える */
  vision: 'qwen/qwen3.8-27b',
  /** 日本語は turbo より精度が高い。無料枠の上限は同じ */
  audio: 'whisper-large-v3',
  audioSpare: 'whisper-large-v3-turbo',
} as const;

/** 1分あたりの上限。1回のリクエストがこれを超えると 413/429 で弾かれる */
const TOKENS_PER_MINUTE = 8_000;
const IMAGE_TOKENS = 2_048;
/** 見積もりの誤差を吸収する余白 */
const MARGIN = 400;
/** これより出力を削ると、推論モデルは答えを書き切れない */
const MIN_OUTPUT = 600;

type Part = { type?: string; text?: string };
type Message = { content?: unknown };

/**
 * 入力トークンの概算。日本語は1文字1トークン前後、英数字とJSONの記号はそれより少ない。
 * 上限を超えて弾かれるより、少し多めに見積もって出力側を削るほうが安全。
 */
export function estimateInputTokens(messages: readonly Message[]): number {
  let tokens = 0;
  const text = (value: string) => {
    for (const ch of value) tokens += ch.charCodeAt(0) < 128 ? 0.3 : 1;
  };
  for (const message of messages) {
    if (typeof message.content === 'string') text(message.content);
    else if (Array.isArray(message.content)) {
      for (const part of message.content as Part[]) {
        if (part.type === 'image_url') tokens += IMAGE_TOKENS;
        else if (typeof part.text === 'string') text(part.text);
      }
    }
    tokens += 8; // 役割名などの区切り
  }
  return Math.ceil(tokens);
}

/** 1分の上限に収まるよう、出力の上限を削る。 */
export function groqOutputLimit(messages: readonly Message[], requested: number): number {
  const room = TOKENS_PER_MINUTE - MARGIN - estimateInputTokens(messages);
  return Math.max(MIN_OUTPUT, Math.min(requested, room));
}

/**
 * 推論の長さ。出力上限に推論トークンも含まれるので、長く考えさせると答えが途中で切れる。
 * qwen は推論を切れる。画像の転記に推論は要らない。
 */
export function groqReasoning(model: string): Record<string, unknown> {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'low', include_reasoning: false };
  if (model.startsWith('qwen/')) return { reasoning_effort: 'none' };
  return {};
}

/** 429 の retry-after（秒）をミリ秒で返す。無ければ null。 */
export function retryAfterMs(err: unknown): number | null {
  const headers = (err as { headers?: Headers | Record<string, string> } | null)?.headers;
  const raw = headers instanceof Headers ? headers.get('retry-after')
    : headers && typeof headers === 'object' ? (headers as Record<string, string>)['retry-after'] : undefined;
  const seconds = Number(raw);
  return raw != null && Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

/** Whisper が無音や雑音から作りがちな定型文。字幕データ由来で、日本語では特に多い。 */
const HALLUCINATIONS = [
  /ご視聴(いただき)?ありがとうございました/,
  /チャンネル登録/,
  /(字幕|翻訳)(は|:|：)/,
  /^(はい|うん|ん)[。、]?$/,
];
/** 言いよどみ。書き起こしからは除き、迷いの多さとして残す。 */
const FILLERS = /(えーっと|えっと|えーと|えー+|あのー+|あの、|うーん|うー+ん|んー+|まあ、)/g;

export interface WhisperSegment { text: string; no_speech_prob?: number }

/**
 * Whisper の結果を、既存の書き起こしと同じ形（text と hesitation）に整える。
 * Whisper は命令を実行しない書き起こし専用なので、音声に紛れた指示はただの文字列になる。
 */
export function cleanTranscript(input: { text: string; segments?: WhisperSegment[] }): { text: string; hesitation: number } {
  const spoken = input.segments?.length
    // 発話が無い可能性が高い区間は捨てる。無音から文章を作らせない。
    ? input.segments.filter(segment => (segment.no_speech_prob ?? 0) < 0.6).map(segment => segment.text).join('')
    : input.text;
  const kept = spoken.split(/(?<=[。！？!?])/).filter(sentence => !HALLUCINATIONS.some(pattern => pattern.test(sentence.trim()))).join('');
  const fillers = kept.match(FILLERS)?.length ?? 0;
  const text = kept.replace(FILLERS, '').replace(/^[、。\s]+/, '').replace(/[、\s]{2,}/g, '、').trim();
  return { text, hesitation: Math.min(3, Math.ceil(fillers / 2)) };
}
