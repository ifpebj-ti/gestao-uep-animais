# Gestão UEP - Agropecuária - Animais

![CI](https://github.com/ifpebj-ti/gestao-uep-animais/actions/workflows/ci.yml/badge.svg?branch=main)
![CD](https://github.com/ifpebj-ti/gestao-uep-animais/actions/workflows/cd.yml/badge.svg?branch=main)
[![CodeQL](https://github.com/ifpebj-ti/gestao-uep-animais/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/ifpebj-ti/gestao-uep-animais/security/code-scanning)
[![Security](https://github.com/ifpebj-ti/gestao-uep-animais/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ifpebj-ti/gestao-uep-animais/actions/workflows/security.yml)
![Cobertura de linhas](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/ifpebj-ti/gestao-uep-animais/badges/coverage-lines.json)
![Cobertura de branches](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/ifpebj-ti/gestao-uep-animais/badges/coverage-branches.json)
![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)

Link para apresentação de acompanhamento semanal: https://canva.link/3n39oiun5u3gdbf

## Descrição

Sistema de gestão das Unidades Educativas de Produção (UEPs) agropecuárias (animais), cobrindo
navegação por setores (Bovinocultura, Suinocultura, Caprinocultura, etc.), gestão de rebanho,
controle de estoque de ração, geração de relatórios e apoio a processos de compra.

## Problema resolvido

Centralizar e automatizar o controle das UEPs, hoje feito de forma manual/descentralizada,
reduzindo erros de censo de rebanho, estoque e geração de relatórios.

## Tecnologias

| Camada          | Tecnologia                                      |
|-----------------|-------------------------------------------------|
| Front-end       | HTML, CSS, JavaScript (servido via Nginx)       |
| Back-end        | Node.js 25 + Express (API REST, JWT em cookie HttpOnly, RBAC) |
| Dados           | Python 3.12 + Flask (só saúde, ADR 0019)        |
| Banco de dados  | PostgreSQL 16                                   |
| Infraestrutura  | Docker, Docker Compose, GitHub Actions, GHCR, Caddy, Cloudflare |
| Operação        | Grafana Cloud (Alloy), Portainer CE, backup criptografado com age |

## Estrutura do repositório

```
gestao-uep-animais/
├── frontend/              # Interface web (HTML/CSS/JS + Nginx)
├── backend/               # API REST (Node.js/Express), migrations e testes
├── data/                  # Serviço de dados (Python/Flask): só GET /health, ADR 0019
├── docs/                  # ADRs (docs/adr) e evidências de segurança (docs/seguranca)
├── alloy/                 # Agente de observabilidade (métricas, logs e traces)
├── grafana/               # Painel do Grafana Cloud para importar
├── docker-compose.gerenciamento.yml # Portainer (plataforma de gerenciamento)
├── .github/               # CI, CD, segurança, Dependabot, templates de issue e PR
├── docker-compose.yml     # Ambiente de desenvolvimento (build local)
└── docker-compose.prod.yml# Ambiente de produção (imagens do GHCR)
```

## Arquitetura

Visão geral dos componentes e de como falam entre si. Detalhes na [Wiki](../../wiki) e nas decisões registradas em [`docs/adr`](./docs/adr).

```mermaid
flowchart LR
    U([Usuário<br/>navegador])
    G([Google OAuth<br/>contas institucionais IFPE])
    CF["Cloudflare<br/>DNS, proxy e anti-DDoS"]
    GC([Grafana Cloud<br/>métricas, logs e traces])

    subgraph VM["VM Oracle · Docker Compose"]
        C["Caddy<br/>HTTPS Let's Encrypt<br/>proxy reverso"]
        F["Frontend<br/>Nginx + HTML/CSS/JS"]
        B["Backend<br/>Node.js 25 + Express<br/>JWT em cookie HttpOnly + RBAC"]
        D["Serviço de dados<br/>Python 3.12 + Flask<br/>só /health"]
        DB[("PostgreSQL 16")]
        P["Portainer CE<br/>gerenciamento"]
        A["Grafana Alloy<br/>agente"]
    end

    U -->|"HTTPS<br/>APP_DOMAIN, api. e painel."| CF
    CF -->|"portas 80 e 443<br/>só faixas da Cloudflare"| C
    C -->|páginas estáticas| F
    C -->|API REST| B
    C -->|painel.APP_DOMAIN| P
    B -->|SQL| DB
    B -->|valida login| G
    B -.->|traces OTLP| A
    A -->|envia| GC
```

O navegador carrega as telas pelo domínio principal e chama a API pelo subdomínio `api.`, ambos atendidos pelo mesmo Caddy (ver [`Caddyfile`](./Caddyfile)). Em produção, todo acesso passa antes pela Cloudflare (ADR 0016). O serviço de dados não é exposto pelo proxy e só responde `GET /health` (ADR 0019).

### Fluxo de entrega (CI/CD e segurança)

```mermaid
flowchart LR
    DEV([Dev]) -->|Pull Request| GH[GitHub]
    GH --> CI["ci.yml<br/>lint · SAST Semgrep · testes<br/>frontend · migrações · imagens (PR)"]
    GH --> SEC["security.yml<br/>SCA · Gitleaks · ZAP"]
    GH --> CQ["CodeQL<br/>configuração padrão do GitHub"]
    GH -->|merge na main| CD["cd.yml<br/>Trivy · publicação · release"]
    CD -->|imagens amd64 e arm64| GHCR[(GHCR)]
    GHCR -->|docker compose pull| VM[VM Oracle]
```

| Componente | Responsabilidade |
|------------|------------------|
| Caddy | HTTPS automático e roteamento por domínio (frontend e API) |
| Cloudflare | DNS com DNSSEC, proxy na frente da VM e proteção contra DDoS (ADR 0016) |
| Frontend | Telas por perfil (aluno, técnico, estagiário, professor, diretoria); chama a API com o cookie de sessão |
| Backend | API REST, autenticação (JWT / Google), controle de acesso por perfil, regras de negócio e migrations |
| Serviço de dados | Só `GET /health`; o escopo e o que uma rota nova precisa estão no ADR 0019 |
| PostgreSQL | Banco único, volume persistente, backup diário criptografado fora da VM (ADR 0014) |
| Grafana Alloy | Envia métricas, logs e traces ao Grafana Cloud (ADR 0017) |
| Portainer CE | Gerencia os contêineres pelo navegador em `painel.<domínio>` (ADR 0018) |


## Documentação

Toda a documentação do projeto está na [Wiki](../../wiki):

- 📄 Documento de Visão do Projeto e Análise de Concorrência
- 📋 Requisitos e Backlog, e Matriz de Rastreabilidade
- 🏗️ Arquitetura de Software e Modelagem de Dados (MER)
- 🛡️ Modelagem de Ameaças, Guia de Segurança e Privacidade e Relatório de Segurança
- 🔐 Guia de Boas Práticas de Desenvolvimento Seguro
- 🧪 Estratégia de Testes
- ⚙️ Guia de Execução, Configuração, Deploy e Operação
- 📘 Manual de Uso do Sistema

Outros links:

- 📊 [Backlog e Requisitos (GitHub Projects)](https://github.com/orgs/ifpebj-ti/projects)
- 📝 [Changelog](./CHANGELOG.md)
- 🧭 [Decisões de arquitetura (ADRs)](./docs/adr/README.md)

## Como rodar localmente

Pré-requisitos: Docker e Docker Compose instalados.

```bash
cp .env.example .env
docker compose up --build
```

Serviços disponíveis após subir:

| Serviço   | URL                          |
|-----------|------------------------------|
| Frontend  | http://localhost:8080        |
| Backend   | http://localhost:3000        |
| Health    | http://localhost:3000/health |
| Dados     | http://localhost:5000/health |

As migrations do banco rodam automaticamente na inicialização do backend.

> As contas de demonstração (uma por perfil) são criadas apenas para desenvolvimento.
> Consulte `backend/.env.example`. Nunca use essas credenciais em produção: lá, a migração
> para com erro se uma conta semente ainda tiver a senha padrão (ADR 0020).

## Como rodar em produção

Usa as imagens publicadas no GitHub Container Registry, sem build local, com
proxy reverso Caddy e HTTPS automático (Let's Encrypt):

```bash
cp .env.prod.example .env
# preencha as variáveis obrigatórias: APP_DOMAIN, API_URL, CORS_ORIGINS,
# senhas e JWT_SECRET (gere os segredos com "openssl rand -hex 24")
chmod 600 .env
docker compose up -d     # o COMPOSE_FILE do .env já inclui o proxy
```

Antes de subir, aponte os registros DNS `A` do domínio e de `api.<domínio>` para o
IP do servidor e libere as portas 80 e 443 no firewall. Não exponha as portas
3000, 5000 e 8080 publicamente: o acesso é só pelo proxy.

Em produção, o domínio fica atrás da Cloudflare (ADR 0016), e as portas 80 e
443 aceitam só as faixas de IP dela. O Caddy lê o IP de quem acessa no
`CF-Connecting-IP`, só de conexões vindas dessas faixas. Depois de mudar o
`Caddyfile`, recrie o Caddy: o arquivo é montado no contêiner, e só o
`up -d` não o relê:

```bash
docker compose up -d --force-recreate caddy
```

Para usar uma versão específica, defina `IMAGE_TAG` no `.env` (ex.: `IMAGE_TAG=0.3.0`).

### Domínio e DNS

O domínio `uepanimais.me` é registrado no **Namecheap**, e o DNS fica na
**Cloudflare** (plano gratuito, ADR 0016). Quem tem acesso às duas contas é
Jakelyne Cavalcanti (DevSecOps / Infra).

- **Registros `A`:** `@` e `api` apontam para o IP da VM, em modo proxy
  (nuvem laranja). Quem acessa fala com a Cloudflare, não com a VM.
- **SSL/TLS em "Full (strict)":** a Cloudflare confere o certificado da
  VM. "Always Use HTTPS" e HSTS ficam desligados lá, porque o Caddy já faz
  os dois.
- **DNSSEC ligado na Cloudflare,** com o DS cadastrado no Namecheap. Antes
  de trocar os nameservers de novo, remova o DS no Namecheap e espere ele
  sair do `.me`; trocar com ele ativo deixa o site fora do ar.
- **Firewall:** na Security List da Oracle, as portas 80 e 443 aceitam só as
  15 faixas IPv4 da Cloudflare (regras com a descrição `Cloudflare`). A
  porta 22 continua aberta. Se a Cloudflare publicar faixas novas, atualize
  a Security List e o `Caddyfile`.
- **Se a Cloudflare sair do ar:** deixe os registros em "DNS only" (nuvem
  cinza) e reabra as portas 80 e 443 para `0.0.0.0/0` na Security List da
  Oracle (detalhes no ADR 0016).
- **CAA:** nos nossos registros, só a Let's Encrypt emite certificado
  (`0 issue "letsencrypt.org"`), e as tentativas recusadas são avisadas por
  e-mail (`iodef`). A Cloudflare acrescenta sozinha as autoridades do
  certificado da borda dela (Let's Encrypt, Google, SSL.com, Sectigo e
  DigiCert), também para curinga (`*.uepanimais.me`): por isso o
  `0 issuewild ";"` não impede essas autoridades. Se trocar a autoridade do
  Caddy, atualize o CAA antes.
- Conferir: [dnsviz.net](https://dnsviz.net/d/uepanimais.me/dnssec/) mostra a
  cadeia DNSSEC; `dig CAA uepanimais.me` mostra as autoridades permitidas.

### Backup do banco

O `scripts/backup-db.sh` roda todo dia às 03:00 UTC pela cron da VM:

```bash
0 3 * * * /home/ubuntu/gestao-uep-animais/scripts/backup-db.sh >> /home/ubuntu/backups/backup.log 2>&1
```

- Guarda os dumps em `~/backups`: 7 dias de diários e 4 semanas de semanais.
- Com `BACKUP_REMOTO` no `.env`, envia cada backup para o Object Storage da
  Oracle, criptografado com o [age](https://age-encryption.org) (ADR 0014).
  A VM tem só a chave pública: abrir um backup exige a chave privada, guardada
  pela equipe fora da VM.
- O bucket tem retenção travada de 30 dias e apaga os arquivos com 35. A VM
  só cria e lista arquivos nele, sem chave guardada (instance principal).
- Restaurar: `./scripts/restaurar-db.sh <arquivo.sql.gz>`. Um backup do bucket
  é aberto antes com `age -d -i <chave-privada> -o backup.sql.gz <arquivo.age>`.
- Testar se um backup volta íntegro, sem tocar em nenhum banco real: no
  computador que tem a chave privada, com o Docker ligado,
  `./scripts/testar-restauracao.sh <arquivo.sql.gz.age> <chave-privada>`. Ele
  restaura num Postgres descartável, mostra as linhas de cada tabela e apaga
  tudo no fim.
- Acompanhar: `tail -5 ~/backups/backup.log`. Uma falha no envio aparece como
  `ERRO`, e o backup local continua gravado.

### Observabilidade

Métricas, logs e traces ficam no **Grafana Cloud** (plano gratuito, 14 dias
de retenção; ADR 0017). Na VM roda só o agente **Grafana Alloy**, ligado pelo
`docker-compose.observabilidade.yml` no `COMPOSE_FILE` e pelas variáveis
`GRAFANA_CLOUD_*` do `.env`.

- **Métricas:** CPU, memória, disco e rede da VM e CPU, memória e disco de
  cada contêiner, a cada 60 s. Os contêineres aparecem pelo ID curto
  (`container_id`, o CONTAINER ID do `docker ps`), o mesmo que vai nos logs.
- **Logs:** stdout de todos os contêineres, com `service_name` igual ao nome
  do serviço no compose (`backend`, `frontend`, `db`...).
- **Traces:** cada requisição da API, com o Express e as consultas ao
  Postgres (`backend/src/telemetria.js`), em `gestao-uep-backend`.
- **Dados pessoais:** o agente troca IPs e e-mails por `<ip>` e `<email>` e
  tira a query string antes de enviar. Não escreva dados pessoais nos logs.
- **Painel:** `grafana/painel-sisgep.json`, com a VM, os contêineres, a API
  e os logs. No Grafana: **Dashboards → New → Import**, enviar o arquivo e
  salvar. As fontes de dados (`-prom`, `-logs`, `-traces`) são escolhidas no
  topo do painel. Ao mudar o painel no Grafana, exporte o JSON
  (**Share → Export**, sem marcar a opção de uso externo) e atualize o arquivo.
- O agente tem limite de 200 MB de memória. Conferir o consumo:
  `docker stats --no-stream`.
- Desligar: tirar o arquivo do `COMPOSE_FILE` e rodar
  `docker compose up -d --remove-orphans`. A aplicação não depende dele.

### Plataforma de gerenciamento

O **Portainer CE** mostra os contêineres da VM com estado, logs e consumo, e
reinicia, para e inicia serviços pelo navegador, em `https://painel.<domínio>`
(ADR 0018). Ele não publica porta: o acesso passa pela Cloudflare e pelo Caddy,
como o resto do site.

Para ligar, na VM, na pasta do projeto:

1. Na Cloudflare, crie o registro **A** `painel` com o IP da VM, com o proxy
   ligado (nuvem laranja), igual aos de `@` e `api`.
2. Crie a senha do administrador (fica só na VM, fora do Git) e guarde-a no
   gerenciador de senhas da equipe:
   ```bash
   openssl rand -base64 24 | tr -d '\n' > portainer-admin.txt && chmod 600 portainer-admin.txt
   cat portainer-admin.txt; echo
   ```
3. Acrescente `:docker-compose.gerenciamento.yml` ao `COMPOSE_FILE` do `.env` e suba:
   ```bash
   docker compose up -d && docker compose up -d --force-recreate caddy
   ```
4. Entre em `https://painel.<domínio>` com o usuário `admin` e a senha do
   arquivo.

- Quem entra no Portainer controla o Docker da VM: não compartilhe a senha
  fora da equipe.
- Limite de 128 MB de memória. Conferir: `docker stats --no-stream`.
- Desligar: tirar o arquivo do `COMPOSE_FILE` e rodar
  `docker compose up -d --remove-orphans`.

### Contas da Diretoria

A Diretoria não cria nem desativa outra conta da Diretoria pelo sistema: isso
é feito na VM, na pasta do projeto (ADR 0013). Mantenha sempre **duas contas
ativas**, para uma recuperar a outra.

```bash
docker compose exec -it backend node src/db/conta-diretoria.js listar
docker compose exec -it backend node src/db/conta-diretoria.js criar nome@ifpe.edu.br "Nome Completo"
docker compose exec -it backend node src/db/conta-diretoria.js criar nome@ifpe.edu.br "Nome Completo" --geral
docker compose exec -it backend node src/db/conta-diretoria.js desativar nome@ifpe.edu.br
docker compose exec -it backend node src/db/conta-diretoria.js reativar nome@ifpe.edu.br
docker compose exec -it backend node src/db/redefinir-senha.js nome@ifpe.edu.br
```

- `criar` e `redefinir-senha` pedem a senha no terminal, duas vezes.
- `criar ... --geral` cria um **administrador geral** (ADR 0022): tudo o que a Diretoria faz e,
  além disso, a aba **Todas as Contas**, com as equipes de todos os Professores (ativar,
  desativar, trocar o perfil e mover para outra equipe e UEP). Também só nasce aqui.
- `desativar` encerra as sessões abertas da conta e recusa a última conta ativa.
- Senha da Diretoria perdida: quem tem acesso à VM roda o `redefinir-senha.js`
  para a conta. Enquanto isso, a outra conta ativa segue gerenciando o sistema.
- Criar, desativar e reativar ficam registrados na trilha de auditoria.

## Testes e lint

```bash
# Backend
cd backend
npm install
npx eslint src
npm test               # unitários (integração é pulada sem banco)

# Backend com Postgres (docker compose up db): unitários + integração + cobertura
DB_HOST=localhost DB_PASSWORD=changeme npm run migrate
DB_HOST=localhost DB_PASSWORD=changeme npm run test:coverage   # falha abaixo de 90% (branches 85%); gera coverage/coverage-summary.json

# Dados
cd data
pip install -r requirements-dev.txt
flake8 scripts/ --max-line-length=100
pytest test/ -v --cov=scripts --cov-fail-under=90   # cobre a saúde e a subida, não regra de negócio (ADR 0019)

# Teste de carga (cenários, roteiro e análise em loadtest/README.md)
k6 run -e CENARIO=baixa loadtest/k6-carga.js   # com K6_EMAIL e K6_SENHA no ambiente

# Frontend
cd frontend
npm install
npm run lint:html
npm run lint:css
npx playwright install chromium
npm run test:e2e        # testes de interface (Playwright), sem medir cobertura
npm run test:coverage   # os mesmos testes, falhando abaixo de 90% de statements
```

## Esteira de CI/CD

A esteira tem dois workflows principais, CI e CD, além do Security e do CodeQL. Os quatro têm um badge no topo deste README: o do CodeQL leva aos alertas de Code scanning, e o do Security às execuções da análise de dependências, segredos e DAST.

**CI** — [`ci.yml`](./.github/workflows/ci.yml): valida o código em todo push e pull request para a `main`:

1. **Lint** — ESLint (backend), flake8 (dados), HTMLHint e Stylelint (frontend)
2. **SAST** — Semgrep bloqueia achados de severidade ERROR
3. **Build** — validação de sintaxe e compilação de cada serviço
4. **Testes** — testes unitários do backend e do serviço de dados (cobertura mínima de 90% no serviço de dados)
5. **Testes do frontend** — Playwright com Chromium e axe-core, com a API simulada; falha abaixo de 90% de statements (relatório publicado como artefato `cobertura-frontend`)
6. **Migrações** — executa as migrations contra um PostgreSQL real, checa idempotência, roda o smoke test da API e os testes de integração com cobertura mínima de 90% (branches 85%) (relatório publicado como artefato `cobertura-backend`)
7. **Imagens (só em pull request)** — build de cada serviço, análise Trivy e build multiplataforma (amd64 e arm64), sem publicar
8. **Badges de cobertura (só na `main`)** — gera `coverage-lines` e `coverage-branches` a partir do relatório do c8 e publica na branch `badges`, lida pelos badges do topo

**CD** — [`cd.yml`](./.github/workflows/cd.yml): roda a cada push na `main` e em tags `vX.Y.Z`:

1. **Publicar** — build da imagem, Trivy (bloqueia vulnerabilidade crítica) e envio ao GHCR (`ghcr.io/ifpebj-ti/gestao-uep-animais/<serviço>`), em amd64 e arm64, com SBOM, proveniência e attestation assinada
2. **Release** — cria a tag e a Release automaticamente e versiona as imagens

O workflow [`security.yml`](./.github/workflows/security.yml) roda em PRs e na `main`, e toda segunda-feira:
**SCA** (`npm audit` e `pip-audit`), **dependency-review**, **Gitleaks** (histórico do Git) e **OWASP ZAP baseline** (DAST passivo).

O **CodeQL**, na configuração padrão do GitHub, analisa o JavaScript, o Python e os próprios workflows a cada push e PR; os alertas ficam em **Security → Code scanning**.

Todos os workflows declaram permissões mínimas para o `GITHUB_TOKEN`: só leitura por padrão, e cada job que precisa de mais declara no próprio bloco.

Tags de imagem publicadas: `main` e `sha-<commit>` a cada push na `main`; `X.Y.Z`, `X.Y` e `latest` em cada release (`vX.Y.Z`).

Cada imagem vai com o **SBOM** (a lista de pacotes do SO, do npm e do pip que estão nela) e uma **attestation assinada** pelo GitHub, que prova que ela saiu deste repositório e deste commit. Para conferir antes de usar uma imagem:

```bash
gh attestation verify oci://ghcr.io/ifpebj-ti/gestao-uep-animais/backend:main -R ifpebj-ti/gestao-uep-animais
docker buildx imagetools inspect ghcr.io/ifpebj-ti/gestao-uep-animais/backend:main --format '{{ json .SBOM }}'
```

## Segurança

- Dependências monitoradas semanalmente pelo **Dependabot** (npm, pip, Docker e GitHub Actions)
- Imagens analisadas pelo **Trivy** antes da publicação, publicadas com SBOM e attestation de proveniência assinada
- Autenticação via JWT (HS256 fixo) em cookie `HttpOnly`, `Secure` e `SameSite=Strict`, com sessão de 2 h renovada pelo uso até 12 h, e login com Google restrito a contas institucionais IFPE
- Sessão revogável: trocar a senha ou sair pela API derruba os tokens anteriores da conta
- Limite de tentativas de login por conta e por IP (429 com `Retry-After`), login com tempo e mensagem constantes, e senha padrão de demonstração bloqueada em produção
- Recuperação de senha por e-mail com link de uso único, e política de senha (8 a 72 bytes, letras e números, sem senhas conhecidas)
- Trilha de auditoria somente inserção para logins e toda escrita da API, consultável pela Diretoria em `GET /api/auditoria`; nas ações críticas (excluir e restaurar UEP, mudar conta de terceiro, desativar a própria conta, comandos da VM) o registro entra na mesma transação da ação (ADR 0020); contas são desativadas, nunca apagadas (ADR 0021)
- Exclusão lógica de UEP com confirmação no backend; autocadastro público desligado
- Documentos enviados só como PDF de verdade, sem conteúdo executável (JavaScript, ações automáticas, anexos), e com cota por conta
- Cabeçalhos de segurança na própria API, CORS conferido na subida e limite de relatórios por minuto
- Controle de acesso por perfil (Diretoria > Professor > Equipe)
- HTTPS com certificado Let's Encrypt emitido e renovado automaticamente pelo proxy Caddy; só as portas 22, 80 e 443 ficam abertas no firewall
- Domínio com DNSSEC e registro CAA (só a Let's Encrypt e as autoridades da Cloudflare emitem certificado), contra desvio de DNS e certificado emitido para impostor
- Domínio atrás da Cloudflare contra DDoS, com a VM aceitando conexões web só da Cloudflare e o IP real do usuário preservado para o limite de tentativas
- Segredos fora do repositório (`.env` com `chmod 600`) e varredura de segredos (Secret Scanning) ativa no GitHub
- SAST (Semgrep e CodeQL), SCA, varredura de segredos no histórico (Gitleaks) e DAST (ZAP) rodando no CI
- Testes de autenticação, autorização e injeção na API com Bruno e relatórios do ZAP em [`docs/seguranca`](./docs/seguranca)

Veja a Modelagem de Ameaças e o Guia de Boas Práticas na [Wiki](../../wiki).

## Equipe

| Nome                | Papel                  |
|---------------------|------------------------|
| Jakelyne Cavalcanti | DevSecOps / Infra / QA |
| Lucas Antônio       | Backend / DB           |
| João Guilherme      | Frontend / UX / UI     |

## Licença

Distribuído sob a licença [Apache-2.0](./LICENSE).