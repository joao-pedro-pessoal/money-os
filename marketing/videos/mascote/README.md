# Penny, a mascote

Uma moeda dourada com cara, um rebento verde na cabeça (o dinheiro a crescer) e o M do
Money OS no peito e nas costas. É desenhada em 3D por código, sem ficheiros de modelo.
Aparece nos vídeos; na app ainda não.

As imagens em `imagens/` têm fundo transparente e servem para publicações ou para a loja.

| Ficheiro | O que faz |
| -------- | --------- |
| `penny.mjs` | O corpo, as luzes, as caras (`FACES`) e as poses (`POSES`) |
| `render.cjs` | Tira as fotografias, uma por cada momento pedido |
| `retratos.json` | As poses que estão em `imagens/` |

Precisa do Playwright e do [three.js](https://threejs.org/) 0.170, que não faz parte da app: instalar
numa pasta à parte com `npm install three@0.170` e dizer onde está em `THREE_DIR`.

```
THREE_DIR=/pasta/node_modules/three node render.cjs retratos.json imagens
```

O `render.cjs` não refaz imagens que já existem: apagá-las primeiro depois de mudar a Penny.
Os vídeos tratam disso sozinhos.
