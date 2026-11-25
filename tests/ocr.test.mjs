import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeOcrEndpoint, isValidOcrEndpoint, isOcrConfigured, flattenText, fitSize, runOcr,
} from '../ocr.js';

const SETTINGS = { docintelEndpoint: 'https://example.cognitiveservices.azure.com', docintelKey: 'k' };
const ANALYZE = 'https://example.cognitiveservices.azure.com/documentintelligence/documentModels/prebuilt-read:analyze?api-version=2024-11-30';
const OP = 'https://example.cognitiveservices.azure.com/documentintelligence/documentModels/prebuilt-read/analyzeResults/r1?api-version=2024-11-30';

function accepted(headers = { 'Operation-Location': OP }) {
  return new Response(null, { status: 202, headers });
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// 呼び出しごとに順番に応答を返す。最後の応答は使い切った後も繰り返す。
function fakeFetch(responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  };
  return { impl, calls };
}

// 待たずに待ち時間を記録し、now は待ち時間の合計を返す。
function fakeClock() {
  const waits = [];
  return {
    waits,
    sleep: async (ms) => { waits.push(ms); },
    now: () => waits.reduce((a, b) => a + b, 0),
  };
}

function deps(responses) {
  const { impl, calls } = fakeFetch(responses);
  const clock = fakeClock();
  return { calls, clock, opts: { fetchImpl: impl, sleep: clock.sleep, now: clock.now } };
}

test('runOcr は解析を開始し、Operation-Location を問い合わせて本文を 1 行で返す', async () => {
  const { calls, clock, opts } = deps([
    accepted(),
    () => jsonResponse({ status: 'running' }),
    () => jsonResponse({ status: 'succeeded', analyzeResult: { content: 'We will\nship  it.' } }),
  ]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: true, text: 'We will ship it.' });
  assert.equal(calls[0].url, ANALYZE);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Ocp-Apim-Subscription-Key'], 'k');
  assert.deepEqual(JSON.parse(calls[0].init.body), { base64Source: 'AAAA' });
  assert.equal(calls[1].url, OP);
  assert.equal(calls[1].init.headers['Ocp-Apim-Subscription-Key'], 'k');
  assert.deepEqual(clock.waits, [1000, 1000]);
});

test('runOcr は Retry-After の秒数だけ待つ', async () => {
  const { clock, opts } = deps([
    accepted({ 'Operation-Location': OP, 'Retry-After': '2' }),
    () => jsonResponse({ status: 'succeeded', analyzeResult: { content: 'Hi.' } }),
  ]);
  await runOcr('AAAA', SETTINGS, opts);
  assert.equal(clock.waits[0], 2000);
});

test('runOcr は未設定なら呼び出さない', async () => {
  const { calls, opts } = deps([accepted()]);
  const res = await runOcr('AAAA', {}, opts);
  assert.deepEqual(res, { ok: false, error: '設定ページで Document Intelligence を登録してください' });
  assert.equal(calls.length, 0);
});

test('runOcr は空の content なら見つからないと返す', async () => {
  const { opts } = deps([accepted(), () => jsonResponse({ status: 'succeeded', analyzeResult: { content: '  \n ' } })]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: '画像から英文が見つかりませんでした' });
});

test('runOcr は HTTP エラーを返す', async () => {
  const { opts } = deps([new Response('denied', { status: 401 })]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: 'Document Intelligence がエラーを返しました (401) denied' });
});

test('runOcr は failed を返す', async () => {
  const { opts } = deps([accepted(), () => jsonResponse({ status: 'failed', error: { message: 'bad image' } })]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: '画像を読み取れませんでした: bad image' });
});

test('runOcr は約 8 秒で時間切れにする', async () => {
  const { clock, opts } = deps([accepted(), () => jsonResponse({ status: 'running' })]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: '画像の読み取りに時間がかかりすぎました' });
  assert.ok(clock.now() <= 8000, `waited ${clock.now()}`);
});

test('runOcr は Operation-Location がなければ読み取れないと返す', async () => {
  const { calls, opts } = deps([accepted({})]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: '画像を読み取れませんでした' });
  assert.equal(calls.length, 1);
});

test('runOcr は通信の失敗を返す', async () => {
  const { opts } = deps([new Error('offline')]);
  const res = await runOcr('AAAA', SETTINGS, opts);
  assert.deepEqual(res, { ok: false, error: '通信に失敗しました: offline' });
});

test('エンドポイントを正規化して検証する', () => {
  assert.equal(normalizeOcrEndpoint(' https://x.cognitiveservices.azure.com/ '), 'https://x.cognitiveservices.azure.com');
  assert.equal(normalizeOcrEndpoint('https://x.cognitiveservices.azure.com/documentintelligence/'), 'https://x.cognitiveservices.azure.com');
  assert.equal(isValidOcrEndpoint('https://x.cognitiveservices.azure.com'), true);
  assert.equal(isValidOcrEndpoint('https://x.openai.azure.com'), false);
});

test('isOcrConfigured はエンドポイントとキーが両方あるときだけ真', () => {
  assert.equal(isOcrConfigured(SETTINGS), true);
  assert.equal(isOcrConfigured({ docintelEndpoint: SETTINGS.docintelEndpoint }), false);
  assert.equal(isOcrConfigured(undefined), false);
});

test('fitSize は長い辺が 2000 を超えるときだけ縮小する', () => {
  assert.deepEqual(fitSize(1800, 600), { width: 1800, height: 600, scaled: false });
  assert.deepEqual(fitSize(4000, 1000), { width: 2000, height: 500, scaled: true });
  assert.deepEqual(fitSize(1000, 3000), { width: 667, height: 2000, scaled: true });
});

test('flattenText は改行と連続する空白を 1 つにする', () => {
  assert.equal(flattenText(' a\n\nb   c\t'), 'a b c');
});
