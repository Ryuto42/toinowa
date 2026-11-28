import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const model = vi.hoisted(() => vi.fn());
const whisper = vi.hoisted(() => vi.fn());
const env = vi.hoisted(() => ({ serverEnv: {} as { AI_PROVIDER?: string }, MODEL_TIER: 'dev' }));
vi.mock('@/lib/orcarouter/call', () => ({ callModel: model }));
vi.mock('@/lib/shared/env.server', () => env);
vi.mock('@/lib/orcarouter/client', () => ({ orca: { audio: { transcriptions: { create: whisper } } } }));
vi.mock('@/lib/orcarouter/record', () => ({ recordRun: vi.fn() }));
import { transcribeChunk } from '@/lib/voice/transcribe';
beforeEach(() => { model.mockReset(); whisper.mockReset(); delete env.serverEnv.AI_PROVIDER; });
it('参考文をsystem命令に混ぜず、今回の音声だけを書き起こす契約にする', async () => {
  const spoken = '微分と積分がお互い逆みたいな感じ';
  model.mockResolvedValue({ data: { text: spoken, hesitation: 0 }, meta: {} });
  const result = await transcribeChunk({ audioBase64: 'test', format: 'wav', topic: '不定積分', previousText: '微分を覚えています', trace: { tenantId: 'tenant', traceId: 'trace' } });
  expect(result.data.text).toBe(spoken);
  const messages = model.mock.calls[0][0].messages;
  expect(messages[0].content).not.toContain('微分を覚えています');
  expect(messages[0].content).toContain('空文字');
  expect(messages[1].content[0].text).toContain('微分を覚えています');
  expect(messages[1].content[1]).toEqual({ type: 'input_audio', input_audio: { data: 'test', format: 'wav' } });
});
it('聞き取れなかった区切りを過去の参考文で埋めない', async () => {
  model.mockResolvedValue({ data: { text: '', hesitation: 0 }, meta: {} });
  const result = await transcribeChunk({ audioBase64: 'silence', format: 'wav', previousText: '聞こえた発言', trace: { tenantId: 'tenant', traceId: 'trace' } });
  expect(result.data.text).toBe('');
});
it('Groq では Whisper で書き起こし、お題を語彙の手がかりにする', async () => {
  env.serverEnv.AI_PROVIDER = 'groq';
  whisper.mockResolvedValue({ text: 'えっと、切片はx=0のときのyです。', segments: [{ text: 'えっと、切片はx=0のときのyです。', no_speech_prob: 0.02 }] });
  const result = await transcribeChunk({ audioBase64: Buffer.from('RIFF').toString('base64'), format: 'wav', topic: '一次関数の切片', previousText: '傾きは', trace: { tenantId: 'tenant', traceId: 'trace' } });
  expect(model).not.toHaveBeenCalled();
  expect(whisper.mock.calls[0][0]).toMatchObject({ model: 'whisper-large-v3', language: 'ja', response_format: 'verbose_json' });
  expect(whisper.mock.calls[0][0].prompt).toContain('一次関数の切片');
  expect(result.data).toEqual({ text: '切片はx=0のときのyです。', hesitation: 1 });
});
it('Whisper が全滅しても学習を止めず、空文字でテキスト入力へ戻す', async () => {
  env.serverEnv.AI_PROVIDER = 'groq';
  whisper.mockRejectedValue({ status: 503 });
  const result = await transcribeChunk({ audioBase64: 'AAAA', format: 'wav', trace: { tenantId: 'tenant', traceId: 'trace' } });
  expect(whisper).toHaveBeenCalledTimes(2);
  expect(result.data).toEqual({ text: '', hesitation: 0 });
  expect(result.resolvedModel).toBeNull();
});
