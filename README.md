# NEXUS Intelligence Premium

Aplicativo de análise de dados e apresentações executivas (estoque e
operações de telecom), com contas de usuário, relatórios privados por
usuário e o NEXUS AI usando a chave de IA de cada usuário (BYOK).

**Endereço planejado (grátis, por enquanto):** GitHub Pages —
`https://erickvini15com-eng.github.io/<nome-do-repositorio>/`
Domínio próprio fica como passo opcional para depois (ver o fim deste guia).

## Estrutura do projeto

```
index.html                  o aplicativo (identidade visual original)
auth.css                    tela de acesso e painel da conta
auth.js                     login, cadastro, recuperação/troca de senha, sincronização
supabase-config.js          URL + chave pública do Supabase (preencher)
supabase/
  migrations/               tabelas + Row Level Security (rodar no Supabase)
  functions/nexus-ai/       Edge Function da chave de IA (código pronto, não publicado)
```

## O que já funciona no código

- **Login obrigatório** com e-mail e senha quando o Supabase estiver
  configurado. Sem configuração, o app mostra a tela “aguardando
  configuração” e pode ser usado em modo local, sem conta.
- **Cadastro** só com e-mail e senha (mínimo 8 caracteres, com
  confirmação de senha e mostrar/ocultar), com e-mail de confirmação.
- **E-mail ou senha errados:** mensagem única “E-mail ou senha
  incorretos.” — o app nunca revela qual dos dois errou.
- **Esqueci minha senha:** link seguro por e-mail; ao clicar, a pessoa
  cai na tela de criar senha nova. A mensagem é a mesma exista a conta
  ou não.
- **Trocar senha logado:** em Configurações → Minha conta, pedindo a
  senha atual (reautenticação) antes de trocar. Também tem sair da
  conta e o e-mail do usuário aparece na barra lateral.
- **Dados por usuário:** o estado do app (projetos, lançamentos,
  relatórios e configurações) sincroniza para a tabela `user_data`,
  um registro JSON por usuário, protegido por RLS — ninguém enxerga os
  dados de ninguém. Ao entrar, os dados da conta são carregados; ao
  alterar, salvam de volta automaticamente (botão “Sincronizar agora”
  força na hora).
- **NEXUS AI (BYOK):** cada usuário coloca a própria chave de IA
  (Claude, ChatGPT, Gemini ou compatível). Hoje a chave fica salva só
  no navegador da pessoa, como já era, e **nunca** é sincronizada nem
  vai para o GitHub. A Edge Function `nexus-ai` já está escrita para o
  próximo passo: guardar a chave criptografada no servidor.

### Limites honestos desta etapa

- A sincronização guarda o estado inteiro do app em um JSON por
  usuário. Se a mesma conta for usada em dois aparelhos ao mesmo
  tempo, vale a última gravação (não há mescla de alterações).
- A chave de IA ainda fica no navegador (sem criptografia), como no
  app original. Mover para a Edge Function é o próximo passo de
  segurança, depois que o Supabase estiver no ar.
- Sem internet, o app continua com os dados locais e sincroniza
  quando a conexão voltar (na próxima alteração ou pelo botão).

## Passo a passo para colocar no ar

### 1. Criar o projeto no Supabase

1. Entre em [supabase.com](https://supabase.com) (pode entrar com o
   GitHub) e crie um projeto novo. Guarde a senha do banco que você
   definir — ela não vai para o código.
2. No projeto, abra **SQL Editor**, cole o conteúdo de
   `supabase/migrations/20261218000001_init.sql` e execute. Isso cria
   as tabelas `profiles`, `user_data` e `ai_keys`, com as travas de
   segurança (RLS) por usuário.
3. Em **Authentication → Providers**, deixe **Email** ativado, com
   confirmação de e-mail ligada.
4. Em **Authentication → URL Configuration**:
   - **Site URL:** o endereço final do app no GitHub Pages, ex.:
     `https://erickvini15com-eng.github.io/nexus-intelligence-premium/`
   - **Redirect URLs:** adicione o mesmo endereço (e, para testar
     local, `http://localhost:8000/` se for usar).
   Sem isso, os links de confirmação e de recuperação de senha não
   voltam para o app.
5. Em **Project Settings → API**, copie a **Project URL** e a chave
   **anon public** (publishable) e cole em `supabase-config.js`.
   - Essa chave é pública por design e pode ficar no repositório.
   - **Nunca** coloque a chave `service_role`/secret no código, no
     GitHub ou no chat.

### 2. Publicar no GitHub

1. Selecione os repositórios que o Muse pode acessar naquele link de
   instalação do GitHub (passo que só o dono da conta pode fazer).
2. Crie o repositório (sugestão: `nexus-intelligence-premium`) e suba
   todos os arquivos deste projeto, **depois** de preencher o
   `supabase-config.js`. Nenhuma senha ou chave secreta entra no
   repositório — o `.gitignore` já bloqueia arquivos de segredo
   comuns.

### 3. Ligar o GitHub Pages (endereço grátis)

1. No repositório: **Settings → Pages**.
2. Em **Build and deployment**, escolha **Deploy from a branch**,
   branch `main`, pasta `/ (root)`, e salve.
3. Em alguns minutos o app fica no ar em
   `https://erickvini15com-eng.github.io/<nome-do-repositorio>/`.
4. Confira se esse endereço é exatamente o que foi colocado no
   Supabase (Site URL e Redirect URLs, passo 1.4).
5. Teste o fluxo completo: criar conta → confirmar pelo e-mail →
   entrar → errar a senha de propósito (tem que aparecer “E-mail ou
   senha incorretos.”) → esqueci minha senha → trocar a senha logado.

### 4. (Depois) Chave de IA criptografada no servidor

Com o Supabase no ar, publicar a Edge Function pronta em
`supabase/functions/nexus-ai`:

```bash
supabase functions deploy nexus-ai
supabase secrets set AI_KEYS_ENCRYPTION_KEY=<base64 de 32 bytes aleatórios>
```

Depois disso, ligar a tela de configurações do NEXUS AI nela
(salvar/testar/apagar chave e conversar via servidor), para a chave
de cada usuário nunca ficar no navegador.

### 5. (Depois, opcional) Domínio próprio

Quando quiser sair do endereço `github.io`:

1. Compre o domínio num registrador (Registro.br, Cloudflare etc.).
2. No repositório, **Settings → Pages → Custom domain**, informe o
   domínio (isso cria um arquivo `CNAME`).
3. No DNS do domínio, crie os registros que o GitHub indicar
   (para subdomínio, um `CNAME` apontando para
   `erickvini15com-eng.github.io`).
4. Ative **Enforce HTTPS** no GitHub Pages.
5. Atualize **Site URL** e **Redirect URLs** no Supabase para o novo
   domínio — senão os e-mails de confirmação/recuperação quebram.

## O que continua manual

- Selecionar os repositórios no GitHub (clique do dono da conta).
- Criar o projeto no Supabase e colar URL + chave pública no
  `supabase-config.js`.
- Conferir os endereços de retorno (Site URL / Redirect URLs).
- Domínio próprio, só quando quiser.
