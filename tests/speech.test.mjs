import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SPEECH_CHARS, SPEECH_SPEEDS, buildSsml, isValidSpeechRegion, isSpeechConfigured, runSpeech,
} from '../speech.js';

const SETTINGS = { speechKey: 'k', speechRegion: 'japaneast' };
const URL_ = 'https://japaneast.tts.speech.microsoft.com/cognitiveservices/v1';

function fakeFetch(response) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    if (response instanceof Error) throw response;
    return response;
  };
  return { impl, calls };
}

const audio = () => new Response(new Uint8Array([1, 2, 3]), { status: 200 });

const ssml = (inner) => `<speak version="1.0" xml:lang="en-US"><voice name="en-US-AvaNeural">${inner}</voice></speak>`;

test('buildSsml は速さの設定がなければニュースキャスター（+20%）、ゆっくりは標準の速さ', () => {
  assert.equal(buildSsml('Hi.', false), ssml('<prosody rate="+20%">Hi.</prosody>'));
  assert.equal(buildSsml('Hi.', true), ssml('Hi.'));
});

test('buildSsml は「普通」なら標準、ゆっくりは -20%', () => {
  assert.equal(buildSsml('Hi.', false, 'normal'), ssml('Hi.'));
  assert.equal(buildSsml('Hi.', true, 'normal'), ssml('<prosody rate="-20%">Hi.</prosody>'));
});

test('buildSsml は「ゆっくり」なら -20%、ゆっくりは -40%', () => {
  assert.equal(buildSsml('Hi.', false, 'slow'), ssml('<prosody rate="-20%">Hi.</prosody>'));
  assert.equal(buildSsml('Hi.', true, 'slow'), ssml('<prosody rate="-40%">Hi.</prosody>'));
});

test('buildSsml は知らない速さの設定をニュースキャスターとして扱う', () => {
  assert.equal(buildSsml('Hi.', false, 'turbo'), buildSsml('Hi.', false, 'newscaster'));
});

test('SPEECH_SPEEDS は設定ページに出す 3 つの速さ', () => {
  assert.deepEqual(Object.keys(SPEECH_SPEEDS), ['newscaster', 'normal', 'slow']);
});

test('runSpeech は設定の速さで SSML を作る', async () => {
  const { impl, calls } = fakeFetch(audio());
  await runSpeech('Hi.', false, { ...SETTINGS, speechSpeed: 'slow' }, impl);
  assert.equal(calls[0].init.body, buildSsml('Hi.', false, 'slow'));
});

test('buildSsml は & < > " \' をエスケープする', () => {
  assert.ok(buildSsml(`R&D <br> "a" 'b'`, false).includes('R&amp;D &lt;br&gt; &quot;a&quot; &apos;b&apos;'));
});

test('isValidSpeechRegion は英小文字・数字・ハイフンだけを受け付ける', () => {
  assert.equal(isValidSpeechRegion('japaneast'), true);
  assert.equal(isValidSpeechRegion('west-us-2'), true);
  assert.equal(isValidSpeechRegion('Japan East'), false);
  assert.equal(isValidSpeechRegion(''), false);
  assert.equal(isValidSpeechRegion(' japaneast'), false);
  assert.equal(isValidSpeechRegion('japaneast.com'), false);
});

test('isSpeechConfigured はキーとリージョンが両方あるときだけ true', () => {
  assert.equal(isSpeechConfigured(SETTINGS), true);
  assert.equal(isSpeechConfigured({ ...SETTINGS, speechRegion: '' }), false);
  assert.equal(isSpeechConfigured(undefined), false);
});

test('runSpeech は未設定なら呼び出さない', async () => {
  const { impl, calls } = fakeFetch(audio());
  const res = await runSpeech('Hi.', false, { speechKey: '' }, impl);
  assert.deepEqual(res, { ok: false, error: '設定ページで Speech のキーを登録してください' });
  assert.equal(calls.length, 0);
});

test('runSpeech は空白だけの英文なら呼び出さない', async () => {
  const { impl, calls } = fakeFetch(audio());
  const res = await runSpeech('  ', false, SETTINGS, impl);
  assert.deepEqual(res, { ok: false, error: '読み上げる英文がありません' });
  assert.equal(calls.length, 0);
});

test('runSpeech は 3000 文字を超えると呼び出さない', async () => {
  const { impl, calls } = fakeFetch(audio());
  const res = await runSpeech('a'.repeat(MAX_SPEECH_CHARS + 1), false, SETTINGS, impl);
  assert.deepEqual(res, { ok: false, error: '読み上げは 3000 文字までです' });
  assert.equal(calls.length, 0);
  const atLimit = await runSpeech('a'.repeat(MAX_SPEECH_CHARS), false, SETTINGS, fakeFetch(audio()).impl);
  assert.equal(atLimit.ok, true);
});

test('runSpeech は URL・ヘッダー・SSML を送り、mp3 を base64 で返す', async () => {
  const { impl, calls } = fakeFetch(audio());
  const res = await runSpeech('Hi.', true, SETTINGS, impl);
  assert.deepEqual(res, { ok: true, audio: 'AQID' });
  assert.equal(calls[0].url, URL_);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Ocp-Apim-Subscription-Key'], 'k');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/ssml+xml');
  assert.equal(calls[0].init.headers['X-Microsoft-OutputFormat'], 'audio-24khz-48kbitrate-mono-mp3');
  assert.equal(calls[0].init.body, buildSsml('Hi.', true));
});

test('runSpeech は HTTP エラーを返す', async () => {
  const { impl } = fakeFetch(new Response('denied', { status: 401 }));
  const res = await runSpeech('Hi.', false, SETTINGS, impl);
  assert.deepEqual(res, { ok: false, error: 'Azure AI Speech がエラーを返しました (401) denied' });
});

test('runSpeech は通信エラーを返す', async () => {
  const { impl } = fakeFetch(new TypeError('offline'));
  const res = await runSpeech('Hi.', false, SETTINGS, impl);
  assert.deepEqual(res, { ok: false, error: '通信に失敗しました: offline' });
});
