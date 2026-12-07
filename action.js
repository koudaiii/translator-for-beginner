import { fitSize } from './ocr.js';

const input = document.getElementById('input');
const result = document.getElementById('result');
let ocrRun = 0;
const send = (msg) => chrome.runtime.sendMessage(msg);
// ポップアップを開いている間は、取得した音声を使い回す
const speak = Lesson.createSpeaker(send, LessonAudio.createWebAudioPlayer());

function recognizedBlock(text) {
  const block = document.createElement('div');
  block.className = 'section';
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = '読み取った英文';
  const body = document.createElement('div');
  body.textContent = text;
  block.append(label, body);
  return block;
}

async function translate({ fromImage = false } = {}) {
  ocrRun += 1;
  const text = input.value.trim();
  result.replaceChildren();
  if (!text) {
    result.textContent = 'テキストを入力してください';
    return;
  }

  if (fromImage) result.append(recognizedBlock(text));
  const view = Lesson.createLessonView(result, undefined, speak);
  try {
    await Lesson.startLesson(text, send, view);
  } catch (e) {
    result.textContent = `表示に失敗しました: ${e.message}`;
  }
}

document.getElementById('translate').addEventListener('click', () => translate());

async function toBase64Jpeg(file) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  // 透過部分は JPEG で黒になるので、白地に描く
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function readImage(file) {
  // 読み取り中に貼り直されたり翻訳し直されたりしたら、古い結果は捨てる
  const run = ++ocrRun;
  const shot = document.createElement('img');
  shot.className = 'shot';
  shot.src = URL.createObjectURL(file);
  result.replaceChildren(shot, '画像を読み取り中…');

  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: 'ocr', image: await toBase64Jpeg(file) });
  } catch (e) {
    res = { ok: false, error: `画像を読み取れませんでした: ${e.message}` };
  }
  if (run !== ocrRun) return;
  if (!res || !res.ok) {
    const error = document.createElement('div');
    error.className = 'error';
    error.textContent = (res && res.error) || '画像を読み取れませんでした';
    result.replaceChildren(shot, error);
    return;
  }
  input.value = res.text;
  await translate({ fromImage: true });
}

// 手で入力し直したら、読み取り中の結果で上書きしない
input.addEventListener('input', () => { ocrRun += 1; });

document.addEventListener('paste', (e) => {
  // Office などは文字と画像を両方載せるので、文字があれば今までどおり文字として貼る
  if (e.clipboardData.types.includes('text/plain')) return;
  const item = [...e.clipboardData.items].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault();
  readImage(item.getAsFile());
});

async function fillSelection() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id === undefined) return;
    const [{ result: selected } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.getSelection().toString(),
    });
    if (selected && selected.trim()) {
      input.value = selected.trim();
      await translate();
    }
  } catch (e) {
    // 選択を取得できないページ（chrome:// など）では何もしない
  }
}

fillSelection();
