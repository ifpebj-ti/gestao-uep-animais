# 0021. Segundo fator (TOTP) no login com senha da Diretoria

- **Status:** Aceito
- **Data:** 2026-12-09
- **Issue:** #304

## Contexto

As contas da Diretoria (ADMIN) gerenciam os Professores e veem todos os setores, e por isso são o alvo de phishing direcionado. Com a senha, qualquer pessoa entrava. O login pelo Google já tem as proteções da conta Google; o login com e-mail e senha não tinha segundo fator.

## Decisão

- **TOTP (RFC 6238),** o código de 6 dígitos dos aplicativos Google Authenticator, Microsoft Authenticator e Aegis, implementado em `utils/totp.js` sem dependência nova. Aceita um período de 30 s de diferença para cada lado, e o último período aceito fica gravado (`mfa_ultimo_passo`), para o mesmo código não valer duas vezes.
- **Login em duas etapas.** Com a senha certa, `POST /api/auth/login` de uma conta ADMIN responde **401** com `details.mfa = { etapa, desafio }` em vez da sessão. O desafio é um JWT de 5 minutos com `tipo: "mfa"`, que o `authenticate` recusa como sessão e que cai se a senha mudar. Escolhemos 401 com detalhes, e não 200, para que um front que ainda não conhece o MFA mostre a mensagem em vez de quebrar. Esse 401 não conta como tentativa falha.
- **Ativação:** `POST /api/auth/mfa/ativacao` gera o segredo e o QR code (enquanto a ativação não é confirmada, o mesmo segredo volta a cada login, para a conta já lida no aplicativo continuar valendo); `POST /api/auth/mfa/ativacao/confirmar` exige o primeiro código e devolve 10 códigos de recuperação, mostrados uma vez só.
- **Verificação:** `POST /api/auth/mfa/verificar` com o código do aplicativo ou um código de recuperação, que vale uma vez.
- **Guarda:** o segredo fica cifrado com AES-256-GCM (chave em `MFA_CHAVE`, ou derivada do `JWT_SECRET` se ela faltar); os códigos de recuperação, só como SHA-256.
- **Tentativas:** código errado entra no mesmo limite do login, por conta e por IP.
- **Perdeu o celular:** `node src/db/conta-diretoria.js zerar-mfa <email>` apaga o segundo fator, derruba as sessões e registra na auditoria.
- **Exigência configurável:** `MFA_DIRETORIA=obrigatorio` obriga toda conta da Diretoria a ativar. Desligado, só pede o código de quem já ativou. Fica desligado por padrão até o front ter as telas, para não trancar a Diretoria fora do login com senha.

## Alternativas consideradas

- **Código por e-mail:** quem tomou a caixa de e-mail (o caso típico de phishing) recebe também o código.
- **WebAuthn/passkeys:** mais forte, mas exige mais trabalho no front e nem todo celular da equipe tem suporte.
- **Biblioteca `otplib`/`speakeasy`:** o algoritmo cabe em poucas linhas, testado contra os vetores da RFC; uma dependência a menos para manter.

## Consequências

- **Positivas:** uma senha roubada da Diretoria não basta mais para entrar.
- **Custo:** o front precisa de duas telas (ativar com QR code e digitar o código) e de ler `details.mfa` do 401.
- **Riscos aceitos:** com `MFA_CHAVE` ausente, trocar o `JWT_SECRET` invalida os MFA cadastrados (a pessoa usa um código de recuperação ou o comando no servidor). O limite de tentativas continua em memória (ver ADR 0006).
