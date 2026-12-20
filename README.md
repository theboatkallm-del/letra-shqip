# Letra Shqip

Tri lojëra shqiptare me letra në një server dhe një aplikacion: **Murlan**, **Pesëkatëshi** dhe **Xing**. Luhen online me shokët (me kod dhome) ose me kompjuterin.

## Si është ndërtuar

| Pjesa | Skedarët | Çfarë bën |
|---|---|---|
| Rregullat | `shared/murlan.js`, `shared/pesekateshi.js`, `shared/xing.js` | Rregullat dhe lojtari kompjuter i secilës lojë. I njëjti kod për serverin dhe faqen. |
| Dhomat | `server/murlan.js`, `server/pesekateshi.js`, `server/xing.js` | Mbajnë lojën, kontrollojnë çdo hedhje, kohëmatësit, rilidhjen. |
| Serveri | `server/index.js` | Shërben faqet dhe lidhjet WebSocket. Çdo lojë lidhet te `/ws/<loja>`. |
| Faqet | `public/index.html` (zgjedhja e lojës), `public/<loja>/` | Hyrja, dhoma e pritjes, tavolina e secilës lojë. |
| Privatësia | `public/privatesia.html` | Faqja që kërkon Google Play, te `/privatesia`. |
| Testet | `test/` | Luajnë qindra lojëra të plota me kompjuterë dhe kontrollojnë rregullat. |

Kodet e dhomave janë të përbashkëta për të tria lojërat, që të mos përsëriten. Një kod Murlani nuk hap dhomë Xingu.

## Ta nisësh në kompjuter

```powershell
npm install
```

```powershell
npm start
```

Pastaj hap http://localhost:3000.

```powershell
npm test
```

## Render

Web Service nga kjo depo: Build command `npm install`, Start command `npm start`, Health check path `/health`, plani Free.

## Aplikacioni Android

1. Te `mobile/server.json` vendos adresën e serverit nga Render.
2. Ngarkoje te GitHub; `.github/workflows/android.yml` e ndërton APK-në.
3. Te **Actions**, ndërtimi i fundit, **Artifacts**: `letra-shqip-apk`.

Emri i aplikacionit: **Letra Shqip**. Identifikuesi: `al.letrashqip.app` (nuk ndryshon më pasi publikohet në Google Play).
