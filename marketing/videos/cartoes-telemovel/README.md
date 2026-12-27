# Vídeo: cartões a sair do telemóvel

28 segundos, 1080x1920, 60 fps, textos em inglês, sem som (a música põe-se no
TikTok ou no CapCut). O resultado está em
[`../finais/2026-12-21-cartoes-telemovel-en-9x16.mp4`](../finais/2026-12-21-cartoes-telemovel-en-9x16.mp4)
e o guião em [`../guioes/2026-12-21-cartoes-telemovel.md`](../guioes/2026-12-21-cartoes-telemovel.md).

Há uma segunda versão, no tema preto e branco da app com o verde e o vermelho:
[`../finais/2026-12-21-cartoes-telemovel-preto-branco-en-9x16.mp4`](../finais/2026-12-21-cartoes-telemovel-preto-branco-en-9x16.mp4).
Gera-se com os mesmos comandos e `THEME=mono` antes; as fotografias dela estão em `ecras-mono/`.

Com os mesmos scripts há mais três, curtos e com um tema cada, no preto e branco:

| `VIDEO=` | Vídeo | Guião |
| -------- | ----- | ----- |
| `cafe` | [Registo rápido, 20 s](../finais/2026-12-22-registo-rapido-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-22-registo-rapido.md) |
| `subscricoes` | [Subscrições, 18 s](../finais/2026-12-22-subscricoes-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-22-subscricoes.md) |
| `fim-do-mes` | [Fim do mês, 21 s](../finais/2026-12-22-fim-do-mes-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-22-fim-do-mes.md) |

E três rápidos, com um corte a cada 1,2 a 1,5 segundos e muitas funcionalidades em cada um:

| `VIDEO=` | Vídeo | Guião |
| -------- | ----- | ----- |
| `dez-coisas` | [Dez coisas, 17 s](../finais/2026-12-23-dez-coisas-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-23-dez-coisas.md) |
| `seis-perguntas` | [Seis perguntas, 14 s](../finais/2026-12-23-seis-perguntas-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-23-seis-perguntas.md) |
| `folha-de-calculo` | [Folha de cálculo, 14 s](../finais/2026-12-23-folha-de-calculo-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-23-folha-de-calculo.md) |

E dois com a [Penny](../mascote/README.md), a mascote:

| `VIDEO=` | Vídeo | Guião |
| -------- | ----- | ----- |
| `penny-apresenta` (com `THEME=mono`) | [A Penny apresenta a app, 17 s](../finais/2026-12-27-penny-apresenta-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-27-penny-apresenta.md) |
| `penny-amigos` (sem `THEME`, em dourado) | [Os amigos da Penny, 14 s](../finais/2026-12-27-penny-amigos-en-9x16.mp4) | [guião](../guioes/2026-12-27-penny-amigos.md) |

Com a Penny a falar:

| `VIDEO=` | Vídeo | Guião |
| -------- | ----- | ----- |
| `penny-espera-voz` (com `THEME=mono`) | [Wait a second, 25 s](../finais/2026-12-27-penny-espera-voz-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-27-penny-espera.md) |
| `penny-apresenta-voz` (com `THEME=mono`) | [A Penny apresenta a app, 20 s](../finais/2026-12-27-penny-apresenta-voz-preto-branco-en-9x16.mp4) | [guião](../guioes/2026-12-27-penny-apresenta.md) |
| `penny-amigos-voz` (em dourado) | [Os amigos da Penny, 15 s](../finais/2026-12-27-penny-amigos-voz-en-9x16.mp4) | [guião](../guioes/2026-12-27-penny-amigos.md) |

As falas estão em `say`, no `anuncios.py`. Depois de mudar uma, correr o `voz.py` (que diz no
início do que precisa) antes do `compose.py`. A voz é sintética, feita neste computador com o
[Kokoro](https://github.com/thewh1teagle/kokoro-onnx) (modelo com licença Apache 2.0), sem enviar nada para fora.

Estes precisam também de `THREE_DIR` (ver o README da mascote). O que a Penny faz em cada
momento está em `penny=[...]`, no `anuncios.py`.

Por exemplo: `VIDEO=cafe THEME=mono python3 compose.py`. As fotografias deles estão em
`ecras-anuncios-mono/` (os três primeiros) e `ecras-anuncios-rapidos-mono/` (os rápidos). Para os ter em dourado é preciso fotografar primeiro, com `SET=anuncios`
(ver o fim desta página).

| Ficheiro | O que faz |
| -------- | --------- |
| `seed-demo.mjs` | Inventa um ano de contas da "Rita" numa base de dados local e vazia |
| `capture.cjs` | Fotografa os ecrãs da app e mede os cartões, para `ecras/` |
| `anuncios.py` | Os guiões: textos, ecrãs, cartões, toques e tempos de cada vídeo |
| `penny.py` | Põe a mascote no vídeo: onde está, o que faz, e pede as imagens que faltam |
| `voz.py` | Faz a voz da Penny, para `../vozes/` |
| `compose.py` | Desenha o telemóvel, a câmara, os cartões e os textos, e gera o MP4 |

## Mudar um texto, uma cor ou o ritmo

Não é preciso abrir a app: as fotografias já estão em `ecras/`. Os textos, a
ordem e os tempos estão em `anuncios.py`. São precisos Python com
`pillow` e `numpy`, o `ffmpeg` e a letra [Inter](https://rsms.me/inter/) em
`.otf` (`FONT_DIR` diz em que pasta está).

```
PREVIEW=sheet python3 compose.py    # folha de contacto, alguns segundos
python3 compose.py                  # o vídeo, uns 5 minutos com 4 núcleos
```

## Voltar a fotografar a app

Só quando os ecrãs mudarem. Numa cópia da app com um `.env` só para isto (nunca
o verdadeiro), `APP_EDITION=money` e uma base de dados local, nova, com "demo"
no nome. Na pasta principal do projeto:

```
npm run db:migrate && npm run db:app-role
node marketing/videos/cartoes-telemovel/seed-demo.mjs
npm run build && npx next start -p 3200
BASE=http://localhost:3200 APP_SECRET=... node marketing/videos/cartoes-telemovel/capture.cjs
```

Com `SET=anuncios` antes do último comando, fotografa os ecrãs dos vídeos curtos e dos rápidos.
Para os rápidos, juntar `FOLDER=ecras-anuncios-rapidos-mono` (ou `ecras-anuncios-rapidos` em dourado). Regista um
café nas contas da Rita, passo a passo, e no fim anula-o com o botão da própria app.

O `seed-demo.mjs` precisa de `DATABASE_ADMIN_URL` no ambiente e recusa qualquer
base de dados que não seja deste computador. O `capture.cjs` precisa do
Playwright e do mesmo `APP_SECRET` do `.env` de demonstração. As datas são as do
dia em que se corre; a partir do dia 20 o mês aparece mais composto.
