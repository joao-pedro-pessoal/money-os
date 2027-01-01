# App · Início e património

O primeiro ecrã: quanto há, quanto ainda se pode gastar e o que vale a pena ver.

## Onde está

- **Ecrãs:** `src/app/(app)/page.tsx`, `src/components/ComputerHome.tsx`, `src/components/PhoneHome.tsx`
- **Regras:** `src/lib/accounting/networth.ts`, `src/lib/accounting/composition.ts`, `src/actions/networth.ts`, `src/actions/dashboard.ts`

## O que não se pode partir

- O património calcula-se só em `networth.ts`. Os testes dele guardam decisões: lê-os primeiro.
- Uma soma a que falte câmbio ou preço diz o que ficou de fora.
- As dívidas descontam-se. Uma dívida sem câmbio não pode desaparecer.
- O histórico usa o câmbio do dia em que foi guardado.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Maquete antes do ecrã](../decisoes/2026-12-21-maquete-antes-do-ecra.md)

## Erros que já aconteceram

- [O mesmo dinheiro contado duas vezes](../licoes/2026-09-10-dinheiro-contado-duas-vezes.md)
- [Moedas somadas sem converter](../licoes/2026-09-10-moedas-somadas-sem-converter.md)
- [Zero em vez de falta](../licoes/2026-09-10-zero-em-vez-de-falta.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "Double counting", "A second definition", "Frozen conversions", "On a phone a page opens".

## Se mudares algo aqui, revê

Widgets, relatórios, fecho do mês, exemplos e imagens de `public/welcome/`.
