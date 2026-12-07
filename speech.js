export const MAX_SPEECH_CHARS = 3000;
export const VOICE = 'en-US-AvaNeural';

const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
// 「再生」はニュースキャスターくらいの速さ。「ゆっくり」は声の標準の速さ
const NORMAL_RATE = '+20%';

const NOT_CONFIGURED = '設定ページで Speech のキーを登録してください';
const EMPTY = '読み上げる英文がありません';
const LIMIT_ERROR = `読み上げは ${MAX_SPEECH_CHARS} 文字までです`;

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export function isValidSpeechRegion(value) {
  return /^[a-z0-9-]+$/.test(value);
}

export function isSpeechConfigured(settings) {
  return Boolean(settings && settings.speechKey && settings.speechRegion);
}

export function buildSsml(text, slow) {
  const escaped = text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
  const body = slow ? escaped : `<prosody rate="${NORMAL_RATE}">${escaped}</prosody>`;
  return `<speak version="1.0" xml:lang="en-US"><voice name="${VOICE}">${body}</voice></speak>`;
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function runSpeech(text, slow, settings, fetchImpl = fetch) {
  if (!isSpeechConfigured(settings)) return { ok: false, error: NOT_CONFIGURED };
  if (!text.trim()) return { ok: false, error: EMPTY };
  if (text.length > MAX_SPEECH_CHARS) return { ok: false, error: LIMIT_ERROR };

  try {
    const res = await fetchImpl(`https://${settings.speechRegion}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': settings.speechKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': OUTPUT_FORMAT,
      },
      body: buildSsml(text, slow),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { ok: false, error: `Azure AI Speech がエラーを返しました (${res.status}) ${detail}`.trim() };
    }
    return { ok: true, audio: toBase64(await res.arrayBuffer()) };
  } catch (e) {
    return { ok: false, error: `通信に失敗しました: ${e.message}` };
  }
}
