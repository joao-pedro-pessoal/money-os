# Lições

O que correu mal ou surpreendeu, com causa conhecida e forma de evitar. Um ficheiro por lição,
com o nome `AAAA-MM-DD-assunto.md`, até 25 linhas. A data é a do primeiro registo.

    ---
    tipo: licao
    estado: ativa            # ativa | substituida
    data: AAAA-MM-DD
    registado_por: claude    # o assistente que escreveu
    fonte: relatório, PR ou tarefa onde se viu
    areas: [engenharia]
    afeta: [caminho/do/ficheiro]
    protegido_por: caminho/do/teste    # só se houver um teste
    ---
    # O problema numa frase

    **Sintoma:** …
    **Causa:** …
    **Evitar:** …

Só entra se for útil noutra tarefa, difícil de descobrir no código e tiver prova. Antes de criar,
procura se já existe, aqui e no [guia técnico](../guia-tecnico.md). Uma lição nova entra aqui; o
guia guarda as explicações longas que já lá estavam. Se um teste puder apanhar o erro, escreve o teste.

## Registos

| Lição | Data |
| --- | --- |
| [Uma migração escrita à mão foi ignorada sem aviso](2026-09-10-migracao-escrita-a-mao.md) | 2026-09-10 |
| [O mesmo dinheiro foi contado duas vezes, em nove ocasiões](2026-09-10-dinheiro-contado-duas-vezes.md) | 2026-09-10 |
| [O dinheiro livre tinha quatro cálculos, três deles errados](2026-09-10-dinheiro-livre-com-quatro-contas.md) | 2026-09-10 |
| [Valores em moedas diferentes foram somados sem converter](2026-09-10-moedas-somadas-sem-converter.md) | 2026-09-10 |
| [Um preço em falta aparecia como zero](2026-09-10-zero-em-vez-de-falta.md) | 2026-09-10 |
| [Formulários funcionavam no PC e falhavam no telemóvel](2026-09-13-telemovel-no-wifi.md) | 2026-09-13 |
| [Compilar com o site de casa ligado deixou-o sem estilos](2026-09-17-compilar-com-o-site-ligado.md) | 2026-09-17 |
| [Na versão compilada, uma gravação usava várias ligações à base](2026-12-23-gravacao-em-varias-ligacoes.md) | 2026-12-23 |
| [Contagens e versões copiadas para documentos ficaram erradas](2027-01-01-numeros-copiados-para-documentos.md) | 2027-01-01 |
