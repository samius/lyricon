# Značky služeb úložiště

Loga Googlu a GitHubu u úložišť v dialogu Úložiště a záloha a v patičce knihovny.
Jsou to ochranné známky svých vlastníků, nepatří pod licenci Lyriconu. Používají se jen
k označení služby, se kterou se aplikace spojuje, beze změny tvaru a barev.

| Soubor | Zdroj | Úprava | Podmínky |
|---|---|---|---|
| `google-g.png` | Balíček Sign in with Google, https://developers.google.com/static/identity/images/signin-assets.zip, soubor `Android + Web/PNG @4x/Light/Theme=Light, Show text=No, Shape=Square, Platform=Android+Web@4x.png` (160 × 160) | Jen ořez na bílou plochu s G: x 24–136, y 24–136 (112 × 112). Pixely beze změny. | https://developers.google.com/identity/branding-guidelines – jen na tlačítku Přihlásit přes Google, na bílém podkladu, s textem. |
| `google-drive.png` | https://www.gstatic.com/images/branding/productlogos/drive_2026/v2/web-64dp/logo_drive_2026_color_2x_web_64dp.png (128 × 128) | Žádná. | https://developers.google.com/workspace/drive/api/guides/branding – jen k označení, že písně jsou na Google Disku; smí se zmenšit. |
| GitHub mark (inline SVG v `src/dom.js`) | Balíček https://brand.github.com/GitHub_Logos.zip, `GitHub Logos/SVG/GitHub_Invertocat_Black.svg` | Cesta beze změny; vypuštěný `clipPath` přes celý viewBox a `fill` (černá / bílá v tmavém režimu přes CSS). | https://brand.github.com/foundations/logo – jen černá nebo bílá, beze změn tvaru. |

Obrázky jsou v repu, aplikace je za běhu nikde nestahuje (CSP `img-src 'self'`).
