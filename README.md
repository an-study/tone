# Tone

写真の色を整えて、端末に保存するアプリ。https://tone.ankocompany.com

- ビルドなしの静的サイト。写真は端末の中だけで加工し、どこにも送らない（`vercel.json` で外部への通信を禁止している）
- 紹介ページは https://ankocompany.com/tone/ （`ankocompany` リポジトリ）
- ホーム画面用のアイコンは `icon-*.png` と `apple-icon.png`。差し替えたら `manifest.webmanifest` と `index.html` の `?v=` も上げる
- `app.js` や `app.css` を直したら、`index.html` の `?v=` を1つ上げる
