import { describe, expect, it } from 'vitest';
import { cleanTranscript, estimateInputTokens, groqOutputLimit, groqReasoning, retryAfterMs, GROQ_MODELS } from '@/lib/orcarouter/groq';
import { modelsForClass } from '@/lib/orcarouter/selection';

describe('Groq の無料枠に合わせた呼び出し', () => {
  it('用途ごとの段は Groq のモデルだけで組む', () => {
    const groq = { AI_PROVIDER: 'groq' as const };
    for (const kind of ['economy', 'standard', 'advanced'] as const) {
      expect(modelsForClass(kind, groq)).toEqual([GROQ_MODELS.text, GROQ_MODELS.textSpare]);
    }
    expect(modelsForClass('vision', groq)).toEqual([GROQ_MODELS.vision]);
    expect(modelsForClass('exam', groq)).toEqual([GROQ_MODELS.vision]);
    expect(modelsForClass('audio', groq)).toEqual([GROQ_MODELS.audio, GROQ_MODELS.audioSpare]);
    // 指定が無ければ従来どおり OrcaRouter の段
    expect(modelsForClass('advanced', {})[0]).toBe('orcarouter/toinowa-advanced');
  });

  it('入力と出力の合計が1分8,000トークンに収まるよう出力上限を削る', () => {
    const small = [{ content: 'こんにちは' }];
    expect(groqOutputLimit(small, 1500)).toBe(1500);
    const big = [{ content: 'あ'.repeat(5000) }];
    const limit = groqOutputLimit(big, 4500);
    expect(estimateInputTokens(big) + limit).toBeLessThanOrEqual(8000);
    // 画像は1枚2,048トークンで数える
    expect(estimateInputTokens([{ content: [{ type: 'image_url' }, { type: 'text', text: 'abc' }] }])).toBeGreaterThanOrEqual(2048);
    // 収まらないほど大きくても、答えを書ける最低限は残す
    expect(groqOutputLimit([{ content: 'あ'.repeat(20000) }], 4500)).toBe(600);
  });

  it('推論はモデルに合わせて短くする', () => {
    expect(groqReasoning('openai/gpt-oss-120b')).toEqual({ reasoning_effort: 'low', include_reasoning: false });
    expect(groqReasoning('qwen/qwen3.8-27b')).toEqual({ reasoning_effort: 'none' });
    expect(groqReasoning('whisper-large-v3')).toEqual({});
  });

  it('retry-after を読む', () => {
    expect(retryAfterMs({ headers: new Headers({ 'retry-after': '7' }) })).toBe(7000);
    expect(retryAfterMs({ headers: { 'retry-after': '0.5' } })).toBe(500);
    expect(retryAfterMs({ headers: new Headers() })).toBeNull();
    expect(retryAfterMs(new Error('x'))).toBeNull();
  });

  it('Whisper の結果から言いよどみと無音の幻覚を除く', () => {
    expect(cleanTranscript({ text: 'えーっと、傾きは、あのー、yの増え方です。' })).toEqual({ text: '傾きは、yの増え方です。', hesitation: 1 });
    // 発話が無い区間と、字幕データ由来の定型文は捨てる
    expect(cleanTranscript({ text: '', segments: [
      { text: '切片はx=0のときのyです。', no_speech_prob: 0.05 },
      { text: 'ご視聴ありがとうございました。', no_speech_prob: 0.2 },
      { text: 'ありがとう', no_speech_prob: 0.9 },
    ] })).toEqual({ text: '切片はx=0のときのyです。', hesitation: 0 });
    expect(cleanTranscript({ text: 'はい。' }).text).toBe('');
  });
});
