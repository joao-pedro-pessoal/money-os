# App · Aspeto, telemóvel e línguas

Temas, disposição no computador e no telemóvel, modos Simples e Completo, e as línguas.

## Onde está

- **Ecrãs:** `src/app/globals.css`, `src/app/(app)/settings/page.tsx`, `src/components/PanelFrame.tsx`, `src/components/MobileMode.tsx`
- **Regras:** `src/lib/i18n/`, `src/lib/ui/panels.ts`, `src/lib/themeColors.ts`

## O que não se pode partir

- O que é só do telemóvel fica abaixo de 768 px. O computador não muda.
- Uma cor usada num sítio existe em todos os temas, e lê-se em todos.
- Um painel novo fica fechado no telemóvel, a não ser que se decida o contrário.
- Uma escolha da pessoa vale mais do que o valor de partida.
- Um filtro na mesma página não a faz voltar ao topo.
- Uma janela desenhada dentro de uma linha de lista usa `src/components/useStaysModal.ts`: guardar pode mudar a linha de sítio e tirar a janela de cima.
- O catálogo da língua é um ficheiro; não vai dentro de cada página.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Maquete antes do ecrã](../decisoes/2026-12-21-maquete-antes-do-ecra.md)
- [Lançamento em inglês](../decisoes/2026-10-30-lancamento-em-ingles.md)

## Erros que já aconteceram

- [Telemóvel no Wi-Fi](../licoes/2026-09-13-telemovel-no-wifi.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "An unlayered rule", "A token used anywhere", "On a phone", "The dictionary is a file", "Nested tables".

## Se mudares algo aqui, revê

As [regras de desenho](../../docs/DESIGN.md), as 15 línguas, e a versão compilada: o CSS pode sair diferente.
