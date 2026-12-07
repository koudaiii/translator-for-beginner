// Web Audio で mp3（base64）を鳴らす。<audio> 要素はページの CSP（media-src）に止められることがあるので使わない。
// action.html（ポップアップ）と content.js（ページ上の吹き出し）で共有する。
(() => {
  if (globalThis.LessonAudio) return;

  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function createWebAudioPlayer() {
    let context = null;
    let source = null;
    // play と stop のたびに進める。await の後で変わっていたら、その play は古いので鳴らさない
    let generation = 0;

    // 再生ボタンを押した後に作る。ページはクリック済みなので resume で鳴らせる
    function ensureContext() {
      if (!context) context = new AudioContext();
      return context;
    }

    function stop() {
      generation += 1;
      if (!source) return;
      try { source.stop(); } catch { /* まだ始まっていない、または終わっている */ }
      source = null;
    }

    async function play(audioBase64) {
      stop();
      const mine = generation;
      const ctx = ensureContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const buffer = await ctx.decodeAudioData(base64ToArrayBuffer(audioBase64));
      if (mine !== generation) return;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.onended = () => { if (source === node) source = null; };
      source = node;
      node.start();
    }

    return { play, stop };
  }

  globalThis.LessonAudio = { createWebAudioPlayer };
})();
