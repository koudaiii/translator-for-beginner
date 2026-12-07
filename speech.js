export const MAX_SPEECH_CHARS = 3000;
export const VOICE = 'en-US-AvaNeural';

const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
// 設定ページで選ぶ「再生」の速さ（声の標準からの差、%）。「ゆっくり」はそこからさらに 20% 遅くする
export const SPEECH_SPEEDS = { newscaster: 20, normal: 0, slow: -20 };
const DEFAULT_SPEED = 'newscaster';
const SLOW_OFFSET = -20;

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

export function buildSsml(text, slow, speed = DEFAULT_SPEED) {
  const escaped = text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
  const base = Object.hasOwn(SPEECH_SPEEDS, speed) ? SPEECH_SPEEDS[speed] : SPEECH_SPEEDS[DEFAULT_SPEED];
  const rate = base + (slow ? SLOW_OFFSET : 0);
  const body = rate === 0 ? escaped : `<prosody rate="${rate > 0 ? '+' : ''}${rate}%">${escaped}</prosody>`;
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
      body: buildSsml(text, slow, settings.speechSpeed),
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
