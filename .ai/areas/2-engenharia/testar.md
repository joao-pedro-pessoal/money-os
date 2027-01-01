# Engenharia · Testar

O procedimento completo está no [guia técnico](../../guia-tecnico.md), em "Verify before saying it
works". Aqui está a ordem habitual.

## Enquanto trabalhas

Corre só o que a mudança toca:

```text
npx vitest run caminho/do/teste
```

## Antes de entregar

```text
npx tsc --noEmit
npx vitest run
npx eslint src
npm run build
npm run db:generate
```

- `npm run build` corre numa pasta que não esteja a servir o site de casa.
- `npm run db:generate` tem de dizer que não há alterações, depois de gerada a migração.
- Se mexeste em `mobile/` ou em `src/lib/`, corre também as verificações de `mobile/AGENTS.md`.
- Se mexeste num ecrã, vê-o a 375, 768 e 1280 px, claro e escuro, com e sem dados.
- Se é para o telemóvel, testa no endereço do telemóvel e não em `localhost`.

## Dados para testar

- Dados inventados, numa base local e vazia. Nunca a base publicada.
- Os testes com `postgres` no nome usam uma base em memória, com as migrações verdadeiras.
- `npm run audit` lê a base a que estiver ligado. Com dados reais, só com o sim do dono.

## Ao entregar, diz

O que correste, o resultado, e o que não conseguiste verificar. Um teste que já falhava antes
também se diz, com a prova.
