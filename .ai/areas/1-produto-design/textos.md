# Produto e design · Textos da app

O texto de origem está em inglês, no código. As outras línguas vêm de catálogos.

## Onde está

- **Páginas:** `src/lib/i18n/full/`, um ficheiro por língua. As chaves são a frase em inglês.
- **Entrada e mensagens do servidor:** `src/lib/i18n/source.ts` e `src/lib/i18n/catalogs/`.
- **Textos legais:** `src/lib/legal/`. Passam sempre por Operações e legal.
- **App Android:** textos próprios, em `android-shell/`.

Como funciona: [I18N.md](../../../docs/I18N.md).

## Como se escreve

- Português de Portugal, a tratar por "tu". Frases curtas, sem termos técnicos.
- Uma palavra por ideia: movimento, objetivo, orçamento, saldo, livre, património.
- Um botão diz o que faz. Uma mensagem de erro diz o que aconteceu e o que fazer a seguir.
- "Money OS" não se traduz. Os modos chamam-se Simples e Completo.
- Nomes de contas, categorias e dados da pessoa nunca são traduzidos.

## Ao mudar uma frase

1. Muda-a em todos os catálogos. Os testes de `src/lib/i18n` recusam chaves ou variáveis em falta.
2. Uma frase inteira por chave. Não juntes bocados traduzidos.
3. Singular e plural são duas frases.
4. Se não tens confiança numa língua, deixa o inglês e diz quais ficaram assim.
5. Não envies textos para um tradutor online sem autorização do dono.
