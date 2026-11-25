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
