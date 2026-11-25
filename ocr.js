const API_VERSION = '2024-11-30';
const POLL_MS = 1000;
const TIMEOUT_MS = 8000;
const MAX_SIDE = 2000;

const NOT_CONFIGURED = '設定ページで Document Intelligence を登録してください';
const NOT_FOUND = '画像から英文が見つかりませんでした';
const READ_ERROR = '画像を読み取れませんでした';
const TIMEOUT = '画像の読み取りに時間がかかりすぎました';

export function normalizeOcrEndpoint(value) {
  return value.trim().replace(/\/+$/, '').replace(/\/documentintelligence$/, '');
}

export function isValidOcrEndpoint(value) {
  return /^https:\/\/[a-z0-9-]+\.cognitiveservices\.azure\.com$/i.test(value);
}

export function isOcrConfigured(settings) {
  return Boolean(settings && settings.docintelEndpoint && settings.docintelKey);
}

export function flattenText(content) {
  return content.replace(/\s+/g, ' ').trim();
}

export function fitSize(width, height, max = MAX_SIDE) {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height, scaled: false };
  const ratio = max / longest;
  return { width: Math.round(width * ratio), height: Math.round(height * ratio), scaled: true };
}

async function httpError(res) {
  const detail = await res.text().catch(() => '');
  return { ok: false, error: `Document Intelligence がエラーを返しました (${res.status}) ${detail}`.trim() };
}

// Retry-After（秒）があればそれに従う。ただし 1 秒未満にはしない。
function waitFor(res) {
  const seconds = Number(res.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(POLL_MS, seconds * 1000) : POLL_MS;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runOcr(base64, settings, { fetchImpl = fetch, sleep = defaultSleep, now = Date.now } = {}) {
  if (!isOcrConfigured(settings)) return { ok: false, error: NOT_CONFIGURED };
  const headers = { 'Ocp-Apim-Subscription-Key': settings.docintelKey };

  try {
    const started = now();
    const res = await fetchImpl(
      `${settings.docintelEndpoint}/documentintelligence/documentModels/prebuilt-read:analyze?api-version=${API_VERSION}`,
      { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ base64Source: base64 }) },
    );
    if (res.status !== 202) return httpError(res);
    const location = res.headers.get('Operation-Location');
    if (!location) return { ok: false, error: READ_ERROR };

    let wait = waitFor(res);
    for (;;) {
      if (now() - started + wait > TIMEOUT_MS) return { ok: false, error: TIMEOUT };
      await sleep(wait);
      const poll = await fetchImpl(location, { headers });
      if (!poll.ok) return httpError(poll);
      const body = await poll.json();
      if (body.status === 'succeeded') {
        const text = flattenText((body.analyzeResult && body.analyzeResult.content) || '');
        return text ? { ok: true, text } : { ok: false, error: NOT_FOUND };
      }
      if (body.status === 'failed') {
        const message = body.error && body.error.message;
        return { ok: false, error: message ? `${READ_ERROR}: ${message}` : READ_ERROR };
      }
      wait = waitFor(poll);
    }
  } catch (e) {
    return { ok: false, error: `通信に失敗しました: ${e.message}` };
  }
}
