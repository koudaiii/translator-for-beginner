import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../audio.js', import.meta.url), 'utf8');

// decodeAudioData の完了を手で制御できる AudioContext
function loadAudio() {
  const decodes = [];
  const started = [];
  const stopped = [];
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.destination = {}; }
    resume() { return Promise.resolve(); }
    decodeAudioData(buffer) {
      return new Promise((resolve) => decodes.push({ buffer, resolve }));
    }
    createBufferSource() {
      const node = {
        connect() {},
        start() { started.push(node.buffer); },
        stop() { stopped.push(node.buffer); },
      };
      return node;
    }
  }
  const context = vm.createContext({ AudioContext: FakeAudioContext, atob, Uint8Array });
  vm.runInContext(code, context);
  return { LessonAudio: context.LessonAudio, decodes, started, stopped };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('後から呼んだ play の音声だけが鳴り、先の play はデコードが遅れて終わっても鳴らない', async () => {
  const { LessonAudio, decodes, started } = loadAudio();
  const player = LessonAudio.createWebAudioPlayer();
  const a = player.play('QQ==');
  await flush();
  const b = player.play('Qg==');
  await flush();
  decodes[1].resolve('buffer-b');
  await b;
  decodes[0].resolve('buffer-a');
  await a;
  assert.deepEqual(started, ['buffer-b']);
});

test('デコード中に stop したら鳴らさない', async () => {
  const { LessonAudio, decodes, started } = loadAudio();
  const player = LessonAudio.createWebAudioPlayer();
  const a = player.play('QQ==');
  await flush();
  player.stop();
  decodes[0].resolve('buffer-a');
  await a;
  assert.deepEqual(started, []);
});
