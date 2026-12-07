import { isValidEndpoint, normalizeEndpoint } from './ai.js';
import { isValidOcrEndpoint, normalizeOcrEndpoint } from './ocr.js';
import { SPEECH_SPEEDS, isValidSpeechRegion } from './speech.js';

const DEFAULT_DEPLOYMENT = 'gpt-6-luna';
const fields = ['key', 'region', 'aoaiEndpoint', 'aoaiKey', 'aoaiDeployment', 'docintelEndpoint', 'docintelKey', 'speechKey', 'speechRegion', 'speechSpeed'];
const inputs = Object.fromEntries(fields.map((id) => [id, document.getElementById(id)]));
const status = document.getElementById('status');

chrome.storage.local.get(fields).then((saved) => {
  for (const id of fields) inputs[id].value = saved[id] || '';
  if (!inputs.aoaiDeployment.value) inputs.aoaiDeployment.value = DEFAULT_DEPLOYMENT;
  if (!Object.hasOwn(SPEECH_SPEEDS, inputs.speechSpeed.value)) inputs.speechSpeed.value = 'newscaster';
});

function showStatus(message) {
  status.textContent = message;
  setTimeout(() => { status.textContent = ''; }, 4000);
}

document.getElementById('save').addEventListener('click', async () => {
  const aoaiEndpoint = normalizeEndpoint(inputs.aoaiEndpoint.value);
  if (aoaiEndpoint && !isValidEndpoint(aoaiEndpoint)) {
    showStatus('エンドポイントは https://<リソース名>.openai.azure.com の形式で入力してください');
    return;
  }
  const docintelEndpoint = normalizeOcrEndpoint(inputs.docintelEndpoint.value);
  if (docintelEndpoint && !isValidOcrEndpoint(docintelEndpoint)) {
    showStatus('Document Intelligence のエンドポイントは https://<リソース名>.cognitiveservices.azure.com の形式で入力してください');
    return;
  }
  const speechRegion = inputs.speechRegion.value.trim();
  if (speechRegion && !isValidSpeechRegion(speechRegion)) {
    showStatus('Speech のリージョンは japaneast のように英小文字・数字・ハイフンで入力してください');
    return;
  }
  inputs.aoaiEndpoint.value = aoaiEndpoint;
  inputs.speechRegion.value = speechRegion;
  inputs.docintelEndpoint.value = docintelEndpoint;
  await chrome.storage.local.set({
    key: inputs.key.value.trim(),
    region: inputs.region.value.trim(),
    aoaiEndpoint,
    aoaiKey: inputs.aoaiKey.value.trim(),
    aoaiDeployment: inputs.aoaiDeployment.value.trim() || DEFAULT_DEPLOYMENT,
    docintelEndpoint,
    docintelKey: inputs.docintelKey.value.trim(),
    speechKey: inputs.speechKey.value.trim(),
    speechRegion,
    speechSpeed: inputs.speechSpeed.value,
  });
  showStatus('保存しました');
});
