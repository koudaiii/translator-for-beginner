# translator-for-beginner

## 画像の英文を読み取る（拡張機能）

選択できない英文（動画の字幕、画像、Teams など）は、スクリーンショットを貼って翻訳できます。

1. macOS で `⌘⌃⇧4` を押し、英文の範囲を選んでクリップボードに撮る
2. ツールバーの拡張機能アイコンでポップアップを開き、`⌘V` で貼る
3. 読み取った英文の下に、翻訳・文法解説・英文の添削が出る

### 準備

Azure AI Document Intelligence のリソースを作り、設定ページにエンドポイントとキーを登録します（無料の F0 で月 500 ページまで）。

```sh
az cognitiveservices account create --kind FormRecognizer --sku F0 \
  --name <リソース名> --custom-domain <リソース名> --resource-group <リソースグループ> --location japaneast
```

エンドポイントは `https://<リソース名>.cognitiveservices.azure.com` の形式です。

## 英文を読み上げる（拡張機能）

「英文を直す」に出る英文を、Azure AI Speech のニューラル音声で聞けます。発音を真似する手本に使えます。

- 「直した英文」（直した後の全文）と、4 つの言い回しのそれぞれに `▶ 再生` と `🐢 ゆっくり` のボタンがあります
- 「再生」の速さは設定ページで、ニュースキャスター（標準より 20% 速い。初期値）・普通・ゆっくり（標準より 20% 遅い）から選べます。「ゆっくり」はそこからさらに 20% 遅くなります
- ツールバーのポップアップでも、ページ上の吹き出しでも使えます
- 一度聞いた英文は、ポップアップや吹き出しを閉じるまで取り直さずに再生します

### 準備

Azure AI Speech のリソースを作り、設定ページにキーとリージョンを登録します（無料の F0 はニューラル音声が月 50 万文字まで）。

```sh
az cognitiveservices account create --kind SpeechServices --sku F0 \
  --name <リソース名> --resource-group <リソースグループ> --location japaneast
```

マルチサービスの Azure AI Services（`AIServices`）のリソースでも、同じキーとリージョンで使えます。手元のリソースは次のコマンドで探せます。

```sh
az cognitiveservices account list \
  --query "[?kind=='SpeechServices' || kind=='AIServices'].{name:name, rg:resourceGroup, region:location, kind:kind}" -o table
```

設定ページに入れる値は次のとおりです。

```sh
# キー：画面に出さずにクリップボードへコピーし、設定ページのキー欄に ⌘V で貼る
az cognitiveservices account keys list -n <リソース名> -g <リソースグループ> --query key1 -o tsv | tr -d '\n' | pbcopy

# リージョン：表示された値（例: japaneast）をリージョン欄に入れる
az cognitiveservices account show -n <リソース名> -g <リソースグループ> --query location -o tsv
```

0.9.0 で読み上げ用の接続先（`*.tts.speech.microsoft.com`）を追加したため、更新時にブラウザが権限の再承認を求める場合があります。
