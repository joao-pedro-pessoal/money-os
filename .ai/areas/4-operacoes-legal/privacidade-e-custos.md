# Operações e legal · Privacidade e custos

## Entra um fornecedor ou um dado novo

O aviso de privacidade é uma promessa sobre o código. Responde antes de Engenharia começar:

1. Que dados saem, para quem, e em que país ficam?
2. Por quanto tempo? Apagam-se quando a pessoa apaga a conta?
3. É mesmo preciso? Há forma de o fazer sem enviar nada?
4. Precisa de contrato ou de consentimento?

Depois, no mesmo pull request: `src/lib/legal/documents.ts` nas línguas todas, a data
`LEGAL_UPDATED`, e as respostas de dados em [PLAY_STORE.md](../../../docs/PLAY_STORE.md).

**Pede sempre autorização ao dono.** Os textos finais devem ser revistos por um advogado. Ver a
[lista legal](../../../docs/LEGAL_SECURITY_CHECKLIST.md).

## Entra uma despesa

Apresenta ao dono uma tabela com o preço atual, o que inclui, o que acontece ao passar o limite, e
como se cancela. Com a ligação da página oficial e a data. Um assistente não paga nem cria contas.

Limites já conhecidos, por confirmar antes de decidir: a Vercel gratuita é só para uso não
comercial, e a base gratuita tem um número de horas por mês. Ver o
[plano até ao lançamento](../../../docs/PLANO_LANCAMENTO.md), "Alojamento".

## Nunca

- Dar parecer jurídico como certo.
- Anunciar preços ou planos pagos no repositório: é público.
