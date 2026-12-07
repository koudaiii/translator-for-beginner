import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Lesson = require('../lesson.js');

function recorder() {
  const events = [];
  return {
    events,
    ui: {
      translation: (res) => events.push(['translation', res]),
      aiStarted: () => events.push(['aiStarted']),
      ai: (task, res) => events.push(['ai', task, res]),
    },
  };
}

function fakeSend(handlers) {
  const sent = [];
  const send = (msg) => {
    sent.push(msg);
    const handler = handlers[msg.type];
    return handler ? handler(msg) : Promise.resolve(undefined);
  };
  return { send, sent };
}

const ok = (data) => Promise.resolve({ ok: true, data });

test('hasKana はひらがなとカタカナを検出する', () => {
  assert.equal(Lesson.hasKana('これはペンです'), true);
  assert.equal(Lesson.hasKana('カタカナ'), true);
  assert.equal(Lesson.hasKana('This is a pen.'), false);
  assert.equal(Lesson.hasKana('東京'), false);
});

test('英文なら翻訳と 4 つの AI 処理をすべて依頼する', async () => {
  const { send, sent } = fakeSend({
    translate: () => Promise.resolve({ ok: true, text: '訳', detected: 'en' }),
    aiAvailable: () => Promise.resolve(true),
    reading: () => ok({ literal: 'x', vocabulary: [] }),
    grammar: () => ok({ grammar: [] }),
    corrections: () => ok({ corrections: [] }),
    variants: () => ok({ chat: 'a', email: 'b', spoken: 'c', github: 'd' }),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('I can not do it.', send, ui);

  assert.deepEqual(sent.map((m) => m.type), ['translate', 'aiAvailable', 'reading', 'grammar', 'corrections', 'variants']);
  for (const m of sent) if (m.type !== 'aiAvailable') assert.equal(m.text, 'I can not do it.');
  assert.deepEqual(events.find((e) => e[0] === 'translation'), ['translation', { ok: true, text: '訳', detected: 'en' }]);
  assert.ok(events.some((e) => e[0] === 'aiStarted'));
  assert.deepEqual(events.filter((e) => e[0] === 'ai').map((e) => e[1]).sort(), ['corrections', 'grammar', 'reading', 'variants']);
});

test('AI 処理は翻訳の完了を待たずに依頼する', async () => {
  let resolveTranslate;
  const { send, sent } = fakeSend({
    translate: () => new Promise((r) => { resolveTranslate = r; }),
    aiAvailable: () => Promise.resolve(true),
  });
  const { ui } = recorder();
  const done = Lesson.startLesson('Hello.', send, ui);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(sent.map((m) => m.type), ['translate', 'aiAvailable', 'reading', 'grammar', 'corrections', 'variants']);
  resolveTranslate({ ok: true, text: 'こんにちは', detected: 'en' });
  await done;
});

test('先に届いた結果から表示する', async () => {
  let resolveGrammar;
  const { send } = fakeSend({
    translate: () => Promise.resolve({ ok: true, text: '訳', detected: 'en' }),
    aiAvailable: () => Promise.resolve(true),
    grammar: () => new Promise((r) => { resolveGrammar = r; }),
    reading: () => ok({ literal: 'x', vocabulary: [] }),
    corrections: () => ok({ corrections: [] }),
    variants: () => ok({ chat: 'a', email: 'b', spoken: 'c', github: 'd' }),
  });
  const { events, ui } = recorder();
  const done = Lesson.startLesson('Hello.', send, ui);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(events.filter((e) => e[0] === 'ai').length, 3);
  resolveGrammar({ ok: true, data: { grammar: [] } });
  await done;
  assert.deepEqual(events.at(-1).slice(0, 2), ['ai', 'grammar']);
});

test('ひらがな・カタカナを含む文では AI 処理を依頼しない', async () => {
  const { send, sent } = fakeSend({
    translate: () => Promise.resolve({ ok: true, text: 'これはペンです', detected: 'ja' }),
    aiAvailable: () => Promise.resolve(true),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('これはペンです', send, ui);
  assert.deepEqual(sent.map((m) => m.type), ['translate']);
  assert.ok(!events.some((e) => e[0] === 'aiStarted'));
});

test('Azure OpenAI が未設定なら翻訳だけを依頼する', async () => {
  const { send, sent } = fakeSend({
    translate: () => Promise.resolve({ ok: true, text: '訳', detected: 'en' }),
    aiAvailable: () => Promise.resolve(false),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('Hello.', send, ui);
  assert.deepEqual(sent.map((m) => m.type), ['translate', 'aiAvailable']);
  assert.ok(!events.some((e) => e[0] === 'aiStarted'));
});

test('応答が undefined でも「作成中」のまま止まらずメッセージになる', async () => {
  const { send } = fakeSend({
    translate: () => Promise.resolve(undefined),
    aiAvailable: () => Promise.resolve(true),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('Hello.', send, ui);
  assert.deepEqual(events.find((e) => e[0] === 'translation'), ['translation', { ok: false, error: '翻訳に失敗しました' }]);
  const aiEvents = events.filter((e) => e[0] === 'ai');
  assert.equal(aiEvents.length, 4);
  for (const [, , res] of aiEvents) assert.deepEqual(res, { ok: false, error: '結果を受け取れませんでした' });
});

test('1 つが例外で失敗しても他の結果は表示する', async () => {
  const { send } = fakeSend({
    translate: () => Promise.reject(new Error('boom')),
    aiAvailable: () => Promise.resolve(true),
    reading: () => Promise.reject(new Error('down')),
    grammar: () => ok({ grammar: [] }),
    corrections: () => ok({ corrections: [] }),
    variants: () => ok({ chat: 'a', email: 'b', spoken: 'c', github: 'd' }),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('Hello.', send, ui);
  assert.deepEqual(events.find((e) => e[0] === 'translation'), ['translation', { ok: false, error: '翻訳に失敗しました: boom' }]);
  assert.deepEqual(events.find((e) => e[1] === 'reading'), ['ai', 'reading', { ok: false, error: '通信に失敗しました: down' }]);
  assert.equal(events.find((e) => e[1] === 'grammar')[2].ok, true);
});

test('aiAvailable が例外になっても翻訳は表示する', async () => {
  const { send } = fakeSend({
    translate: () => Promise.resolve({ ok: true, text: '訳', detected: 'en' }),
    aiAvailable: () => Promise.reject(new Error('down')),
  });
  const { events, ui } = recorder();
  await Lesson.startLesson('Hello.', send, ui);
  assert.equal(events.find((e) => e[0] === 'translation')[1].ok, true);
  assert.ok(!events.some((e) => e[0] === 'aiStarted'));
});

test('同じ環境に 2 回注入してもエラーにならず、最初の定義を使う', () => {
  const code = readFileSync(new URL('../lesson.js', import.meta.url), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(code, context);
  const first = context.Lesson;
  assert.equal(typeof first.startLesson, 'function');
  vm.runInContext(code, context);
  assert.equal(context.Lesson, first);
});

import { installFakeDom } from './fake-dom.mjs';

const flush = () => new Promise((r) => setTimeout(r, 0));

test('AI の結果が壊れていてもそのブロックだけがメッセージになり、訳文は残る', () => {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container);
  view.translation({ ok: true, text: '訳文', detected: 'en' });
  view.aiStarted();
  view.ai('reading', { ok: true, data: null });
  view.ai('variants', { ok: true, data: { chat: 'a', email: 'b', spoken: 'c', github: 'd' } });
  const text = container.textContent;
  assert.ok(text.includes('訳文'));
  assert.ok(text.includes('結果を読み取れませんでした'));
  assert.ok(text.includes('チャット'));
});

test('前の実行の aiStarted が、新しい実行の表示に混ざらない', () => {
  const container = installFakeDom();
  const first = Lesson.createLessonView(container);
  container.replaceChildren();
  const second = Lesson.createLessonView(container);
  first.aiStarted();
  second.aiStarted();
  assert.equal(container.findAll('heading').length, 2);
  assert.equal(container.children.length, 1);
});

test('clipboard がないページではコピーボタンが失敗を表示する', async () => {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container);
  view.aiStarted();
  view.ai('variants', { ok: true, data: { chat: 'a', email: 'b', spoken: 'c', github: 'd' } });
  const [button] = container.findAll('copy');
  assert.equal(globalThis.navigator.clipboard, undefined);
  assert.doesNotThrow(() => button.click());
  await flush();
  assert.equal(button.textContent, 'コピーできませんでした');
});

test('単語・熟語に発音記号とカタカナを並べて表示する', () => {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container);
  view.aiStarted();
  view.ai('reading', {
    ok: true,
    data: { literal: '私は / 再現できない', vocabulary: [{ term: 'reproduce', meaning: '再現する', ipa: 'ˌriːprəˈduːs', katakana: 'リープラドゥース' }] },
  });
  assert.ok(container.textContent.includes('reproduce /ˌriːprəˈduːs/ リープラドゥース — 再現する'), container.textContent);
});

test('文法の説明に紛れ込んだ examples の JSON は表示しない', () => {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container);
  view.aiStarted();
  view.ai('grammar', {
    ok: true,
    data: {
      grammar: [{
        point: '命令文',
        explanation: '動詞の原形から始めます。examples: [{"en":"Choose one task.","ja":"仕事を一つ選んでください。"}]',
        examples: [{ en: 'Choose one task.', ja: '仕事を一つ選んでください。' }, { en: 'Check the result.', ja: '結果を確認してください。' }],
      }],
    },
  });
  assert.ok(container.textContent.includes('動詞の原形から始めます。'), container.textContent);
  assert.ok(!container.textContent.includes('examples:'), container.textContent);
});

const CORRECTIONS = {
  corrected: 'I cannot.',
  corrections: [{ before: 'can not', after: 'cannot', reason: '1 語で書く' }],
};
const VARIANTS = { chat: 'a', email: 'b', spoken: 'c', github: 'Run `npm test`.' };

function recordingSpeak(impl = () => Promise.resolve()) {
  const calls = [];
  const speak = (text, slow) => {
    calls.push([text, slow]);
    return impl(text, slow);
  };
  return { speak, calls };
}

function renderFix(speak) {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container, undefined, speak);
  view.aiStarted();
  view.ai('corrections', { ok: true, data: CORRECTIONS });
  view.ai('variants', { ok: true, data: VARIANTS });
  return container;
}

test('直した英文を直した箇所より前に出す', () => {
  const text = renderFix().textContent;
  assert.ok(text.includes('I cannot.'), text);
  assert.ok(text.indexOf('直した英文') < text.indexOf('直した箇所'), text);
});

test('誤りがなくても直した英文を出す', () => {
  const container = installFakeDom();
  const view = Lesson.createLessonView(container);
  view.aiStarted();
  view.ai('corrections', { ok: true, data: { corrected: 'I can do it.', corrections: [] } });
  const text = container.textContent;
  assert.ok(text.includes('直した英文'), text);
  assert.ok(text.includes('I can do it.'), text);
  assert.ok(text.includes('文法の誤りは見つかりませんでした'), text);
});

test('speak を渡すと直した英文と 4 つの言い回しに再生ボタンが 2 つずつ出る', () => {
  const buttons = renderFix(recordingSpeak().speak).findAll('speak');
  assert.equal(buttons.length, 10);
  assert.deepEqual(buttons.slice(0, 2).map((b) => b.textContent), ['▶ 再生', '🐢 ゆっくり']);
});

test('speak を渡さないと再生ボタンは出ない', () => {
  assert.equal(renderFix().findAll('speak').length, 0);
});

test('再生ボタンは正しいテキストと速さで speak を呼ぶ', () => {
  const { speak, calls } = recordingSpeak();
  const buttons = renderFix(speak).findAll('speak');
  buttons[1].click();
  buttons[2].click();
  assert.deepEqual(calls, [['I cannot.', true], ['a', false]]);
});

test('読み上げにはバッククォートを含めず、表示はそのまま', () => {
  const { speak, calls } = recordingSpeak();
  const container = renderFix(speak);
  container.findAll('speak')[8].click();
  assert.deepEqual(calls, [['Run npm test.', false]]);
  assert.ok(container.textContent.includes('Run `npm test`.'));
});

test('取得中は「読み込み中…」、終わったら元に戻る', async () => {
  let resolve;
  const { speak } = recordingSpeak(() => new Promise((r) => { resolve = r; }));
  const [play, slow] = renderFix(speak).findAll('speak');
  play.click();
  assert.equal(play.textContent, '読み込み中…');
  assert.equal(slow.textContent, '🐢 ゆっくり');
  resolve();
  await flush();
  assert.equal(play.textContent, '▶ 再生');
});

test('失敗したらそのブロックにエラーを出し、次に押すと消える', async () => {
  let fail = true;
  const { speak } = recordingSpeak(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve()));
  const container = renderFix(speak);
  const buttons = container.findAll('speak');
  buttons[2].click();
  await flush();
  const variant = container.findAll('variant')[0];
  assert.equal(variant.findAll('speak-error').map((e) => e.textContent).join(), 'x');
  assert.equal(container.findAll('speak-error').length, 1);
  assert.equal(buttons[2].textContent, '▶ 再生');
  fail = false;
  buttons[2].click();
  await flush();
  assert.equal(container.findAll('speak-error').length, 0);
});

function fakePlayer() {
  const log = [];
  return { log, player: { play: async (audio) => { log.push(['play', audio]); }, stop: () => log.push(['stop']) } };
}

function deferredSend() {
  const sent = [];
  const send = (msg) => new Promise((resolve) => sent.push({ msg, resolve }));
  return { send, sent };
}

test('createSpeaker は取得した音声を再生し、2 回目はキャッシュを使う', async () => {
  const sent = [];
  const send = (msg) => { sent.push(msg); return Promise.resolve({ ok: true, audio: 'A' }); };
  const { log, player } = fakePlayer();
  const speak = Lesson.createSpeaker(send, player);
  await speak('Hi.', false);
  await speak('Hi.', false);
  assert.deepEqual(sent, [{ type: 'speak', text: 'Hi.', slow: false }]);
  assert.deepEqual(log.filter((e) => e[0] === 'play'), [['play', 'A'], ['play', 'A']]);
});

test('createSpeaker は速さが違えば別に取得する', async () => {
  const sent = [];
  const send = (msg) => { sent.push(msg); return Promise.resolve({ ok: true, audio: 'A' }); };
  const speak = Lesson.createSpeaker(send, fakePlayer().player);
  await speak('Hi.', false);
  await speak('Hi.', true);
  assert.deepEqual(sent.map((m) => m.slow), [false, true]);
});

test('createSpeaker は取得中に押された別の英文だけを再生する', async () => {
  const { send, sent } = deferredSend();
  const { log, player } = fakePlayer();
  const speak = Lesson.createSpeaker(send, player);
  const a = speak('A', false);
  const b = speak('B', false);
  await flush();
  sent[1].resolve({ ok: true, audio: 'audio-b' });
  await b;
  sent[0].resolve({ ok: true, audio: 'audio-a' });
  await a;
  assert.deepEqual(log.filter((e) => e[0] === 'play'), [['play', 'audio-b']]);
});

test('createSpeaker は失敗をキャッシュしない', async () => {
  const replies = [{ ok: false, error: 'e' }, { ok: true, audio: 'A' }];
  const sent = [];
  const send = (msg) => { sent.push(msg); return Promise.resolve(replies[sent.length - 1]); };
  const speak = Lesson.createSpeaker(send, fakePlayer().player);
  await assert.rejects(speak('Hi.', false), { message: 'e' });
  await speak('Hi.', false);
  assert.equal(sent.length, 2);
});

test('createSpeaker は送信の例外を通信エラーにする', async () => {
  const speak = Lesson.createSpeaker(() => Promise.reject(new Error('gone')), fakePlayer().player);
  await assert.rejects(speak('Hi.', false), { message: '通信に失敗しました: gone' });
});

test('createSpeaker は呼ばれるたびに再生中の音声を止める', async () => {
  const send = () => Promise.resolve({ ok: true, audio: 'A' });
  const { log, player } = fakePlayer();
  const speak = Lesson.createSpeaker(send, player);
  await speak('Hi.', false);
  await speak('Yo.', false);
  assert.equal(log.filter((e) => e[0] === 'stop').length, 2);
});

test('createSpeaker の cancel は取得中の音声を鳴らさず、再生中の音声を止める', async () => {
  const { send, sent } = deferredSend();
  const { log, player } = fakePlayer();
  const speak = Lesson.createSpeaker(send, player);
  const pending = speak('Hi.', false);
  await flush();
  speak.cancel();
  sent[0].resolve({ ok: true, audio: 'A' });
  await pending;
  assert.deepEqual(log.filter((e) => e[0] === 'play'), []);
  assert.equal(log.filter((e) => e[0] === 'stop').length, 2);
});
