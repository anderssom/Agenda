# Agenda

Compromissos (consultas, reuniões, contas) com avisos no próprio dia, no celular ou no computador, mesmo com o app fechado.

- Os avisos começam às 7h do dia (ou 2 horas antes, se o compromisso for cedo) e se repetem até a hora marcada, ou até o fim do dia se não houver hora.
- Marcar como **feito** para os avisos.
- No iPhone, é preciso adicionar a Agenda à Tela de Início para receber avisos.

## Como funciona

| Parte | Onde |
| --- | --- |
| Tela (HTML, JavaScript e Tailwind) | GitHub Pages |
| Login por código no e-mail e dados | Neon Auth e Data API, regras em `banco/schema.sql` |
| Avisos | `funcao/avisar.mjs`, função do Neon chamada a cada 15 minutos |

## Como implantar

1. **Projeto**: crie um projeto no Neon em uma região com Functions e ligue *Auth* e *Data API* (sem as permissões automáticas para `authenticated`).
2. **Banco**: rode `banco/schema.sql`.
3. **Endereço**: adicione o endereço do site em *Auth → Domains*. Atualize os endereços em `app.js` e no CSP do `index.html`.
4. **Conta**: crie a sua em *Auth → Users* e registre-a: `insert into privado.donos select id::text from neon_auth."user" where email = 'SEU_EMAIL';`. Desligue o cadastro e o login por senha.
5. **Avisos**: gere as chaves com `npx web-push generate-vapid-keys`, ponha a pública em `CHAVE_AVISOS` (`app.js`) e publique:
   ```bash
   neon functions deploy avisar --src funcao/avisar.mjs --config-var VAPID_PUBLICA=... --env VAPID_PRIVADA=...
   neon triggers create --function-slug avisar --name avisos --cron '*/15 * * * *'
   ```

## Desenvolvimento

`npm install`, `npm run build` (gera `assets/`) e `npm run dev`.
