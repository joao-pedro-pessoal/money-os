# Operações e legal · Publicar o site

Juntar ao `main` publica o site na Vercel. **É preciso o sim do dono, para aquele pull request.**

## Antes

1. O pull request está atualizado com o `main` e as verificações passaram.
2. Engenharia disse se a base de dados muda.
3. Se muda, a base é atualizada **primeiro**. O dono faz uma de duas coisas:
   - na pasta do projeto, já com o código novo, corre `npm run db:migrate`;
   - sem a pasta, cola no SQL Editor da Neon um texto preparado e ensaiado por Engenharia.
4. O dono confirma que apareceu a mensagem de sucesso. Só então se junta.
5. Se entrou um fornecedor ou um dado novo, a Privacidade vai no mesmo pull request.

## Depois

1. Confirma que a publicação terminou, no estado do commit no GitHub.
2. Pede ao dono para abrir o site e ver a mudança. Diz-lhe em que página.
3. Vê **Mais → Estado do Money OS**: falhas recentes e alterações em falta na base.
4. Atualiza o `TAREFAS.md`: publicado, com a data, e o que ficou por ver.

## Se correr mal

- A Vercel guarda as publicações anteriores. Voltar atrás é rápido, mas não desfaz a base.
- Diz ao dono o que se vê, desde quando, e o que propões. Ele decide se se volta atrás.

## Definições do site

Estão na Vercel e quem as escreve é o dono. Uma definição mudada só conta depois de **Redeploy**.
A lista está em [FORA_DE_CASA.md](../../../docs/FORA_DE_CASA.md). A `ENCRYPTION_KEY` e a
`DATABASE_ADMIN_URL` ficam de fora da Vercel, de propósito.
