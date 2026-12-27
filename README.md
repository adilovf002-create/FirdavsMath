# FirdavsMath

Al-Xorazmiy oʻquv markazi ustozlari uchun jurnal: davomat, tangalar, toʻlov, guruhlar va oʻquvchilar.

- `docs/`: sayt. GitHub Pages shu papkani koʻrsatadi. Yigʻish (build) bosqichi yoʻq.
- `worker/`: server. Cloudflare Workers'da ishlaydi, maʼlumotlar Cloudflare D1 bazasida.
- Repoda maxfiy narsa saqlanmaydi. Oʻrnatish kodi Cloudflare'da `SETUP_CODE` siri sifatida turadi.

## Kompyuterda koʻrish

    npm install
    npm run demo      # http://127.0.0.1:3000, login admin yoki ustoz, parol demo-parol
    npm test

## Joylash

    npx wrangler secret put SETUP_CODE
    npm run deploy

Keyin server manzilini `docs/config.js` ga yozing. Birinchi administrator saytda oʻrnatish kodi bilan yaratiladi.
