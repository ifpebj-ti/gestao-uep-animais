# Changelog

Todas as mudanças relevantes deste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere a [Semantic Versioning](https://semver.org/lang/pt-BR/).

> **Sobre as versões:** as releases `v0.x.0` (minor) são marcos de entrega e estão descritas neste arquivo. As versões patch (`v0.x.1`, `v0.x.2`, …) são geradas automaticamente pelo pipeline de CD a cada merge na `main`, com imagens publicadas no GHCR com a mesma versão e notas geradas na página de [Releases](https://github.com/ifpebj-ti/gestao-uep-animais/releases). Por isso, elas não são listadas individualmente aqui. O `version` dos `package.json` do backend e do frontend acompanha o marco minor atual; a versão exata em produção é a tag da imagem.

## [Não lançado]

### Segurança
- Backend: contas não são mais apagadas, só desativadas (ADR 0021). Saem as rotas `DELETE /api/users/:id` e `DELETE /api/users/me`; gestores desativam e reativam por `PATCH /api/users/:id { ativo }`, e a própria pessoa desativa a conta em `PATCH /api/users/me/desativar`, com a senha atual. A desativação derruba as sessões abertas e é auditada na mesma transação, e a autoria do que a pessoa registrou se mantém
- Frontend: "Apagar minha conta" vira **Desativar minha conta**, e "remover" vira **desativar** no Controle de Acesso e na Minha Equipe. A conta inativa continua na lista, com o status **Inativo** e o link **ativar**
- Backend: o login com Google de uma conta que já existia e está inativa explica que a conta está inativa, em vez de dizer que ela acabou de ser criada
- Frontend: a tela de login não oferece mais o cadastro público, que o backend já recusava com 403 desde o ADR 0009; o endereço antigo `#/cadastro` abre o login
- DevOps: o `ci.yml` declara `contents: read` como permissão padrão; os jobs `lint`, `sast`, `build`, `test`, `test-frontend` e `migrate` deixam de herdar as permissões padrão do repositório (alertas do CodeQL `actions/missing-workflow-permissions`)
- Backend: depois de trocar a própria senha, a sessão nova é emitida à parte, a partir de uma consulta sem o hash da senha; antes, a linha da conta com o hash era usada para montar o token (alerta do CodeQL `js/clear-text-storage-of-sensitive-data`)
- Frontend: a aba aberta pelo endereço (`#/...`) é escolhida por comparação com nomes fixos, sem buscar a função pelo nome da rota; um nome como `constructor` ou `toString` não chama mais um método herdado do objeto (alerta do CodeQL `js/unvalidated-dynamic-method-call`)
- Backend: excluir e restaurar UEP, mudar perfil, acesso ou senha de outra conta e remover conta gravam a auditoria na mesma transação da ação; se o registro falhar, a ação é desfeita. Os comandos `conta-diretoria.js` e `redefinir-senha.js` também passam a registrar na trilha (ADR 0020)
- Backend: em produção, a migração para com erro se uma conta semente ainda tiver a senha padrão pública, em vez de só avisar no log (ADR 0020)
- DevOps: imagens publicadas com SBOM, proveniência completa e attestation assinada pelo GitHub (`gh attestation verify`), que prova de qual repositório e commit cada imagem saiu
- DevOps: esteira endurecida (#185): GitHub Actions fixadas por SHA de commit (o Dependabot atualiza), imagens do Gitleaks e do ZAP fixadas por versão e digest, e o ZAP sem `-I`, reprovando risco alto e alerta novo, com as regras analisadas em `.zap/rules.tsv`
- DevOps: nginx do frontend e serviço de dados rodando sem root, como o backend: os três contêineres da aplicação não usam root (#185)
- Frontend: formulários de login, cadastro e senha enviam por POST; antes, um Enter antes de o JavaScript carregar mandava e-mail e senha na URL (achado do ZAP, #185)
- Backend: PDF com conteúdo executável (JavaScript, ações automáticas, anexos, XFA) recusado no envio de documentos, com registro na trilha de auditoria (#306, ADR 0015)
- DevOps: DNSSEC e registro CAA no domínio, só com a Let's Encrypt autorizada a emitir certificado (#305)
- DevOps: domínio atrás da Cloudflare contra DDoS, com o Caddy lendo o IP real do usuário no `CF-Connecting-IP` só de conexões vindas da Cloudflare (#303, ADR 0016)

### Adicionado
- **Pedido de acesso** no primeiro login com Google de estudante (`@discente.ifpe.edu.br`, ADR 0023): a pessoa escolhe a UEP e o Professor, a conta fica pendente na Minha Equipe dele (com aviso por e-mail), e o Professor ou o administrador geral aprova escolhendo o perfil, ou recusa. Aprovada sem senha, a pessoa recebe o link para criar a senha, e o login com Google leva à mesma tela. O administrador geral também aprova Professores pendentes escolhendo as UEPs (`POST /api/users/:id/aprovar` e `/recusar`, `POST /api/auth/pedido`, migration 024)
- Backend: cadastrar integrante (ou Professor) sem "senha temporária": a conta nasce sem senha e a pessoa entra pelo Google, se o e-mail for institucional, ou pelo link de convite por e-mail (vale 3 dias, uma vez), que abre a tela de criar senha. `POST /api/users/:id/convite` manda o link de novo, e as contas listadas trazem `sem_senha` (ainda sem senha e sem Google vinculado). Sem e-mail institucional e sem SMTP, a senha temporária continua obrigatória
- Perfil de **administrador geral** (`SUPERADMIN`, ADR 0022): tudo o que a Diretoria faz e, na aba **Todas as Contas**, os Professores e as equipes de todos eles, com o Professor responsável e a UEP de cada pessoa; ativa (aprova) e desativa contas, troca o perfil de quem é de equipe e move a pessoa para a equipe e a UEP de outro Professor (`PATCH /api/users/:id { professorId, uepId }`). Criado só no servidor, com `conta-diretoria.js criar <email> "<nome>" --geral` (migration 023)
- Frontend: no histórico do Estoque, ação **apagar** em cada entrada ou saída (Professor e Técnico), com confirmação que diz quanto o saldo muda; o aviso do servidor aparece quando a entrada não pode ser apagada
- Backend: apagar uma entrada ou saída de estoque lançada por engano (`DELETE /api/ueps/:uepId/estoque/movimentacoes/:id`, Professor e Técnico): o saldo é corrigido na mesma transação, uma entrada não pode ser apagada se deixar o saldo negativo, e a trilha de auditoria guarda o lançamento apagado (`estoque.movimentacao_apagada`)
- Frontend: em **Minha Equipe** e no **Controle de Acesso**, a senha temporária passa a ser opcional; sem ela, o aviso diz se a pessoa entra com o Google ou pelo convite por e-mail, a conta aparece como "Aguardando 1º acesso" e o convite pode ser reenviado pela própria linha
- Frontend: no Estoque, botão **Excluídos** com os insumos excluídos da UEP e a ação "restaurar" (Professor e Técnico); a confirmação de exclusão avisa que o histórico fica, e o histórico marca as movimentações de insumo excluído
- Frontend: a tela de login destaca o botão do Google; e-mail e senha ficam num bloco recolhido ("Entrar com e-mail e senha"), que abre sozinho quando o Google está indisponível e para quem entrou por e-mail da última vez naquele navegador
- Frontend: em **Meu perfil**, trocar a própria senha (com a senha atual; as outras sessões caem) e apagar a própria conta (com a senha; a última conta ativa da Diretoria é recusada), usando as rotas `PATCH /api/users/me/senha` e `DELETE /api/users/me` que já existiam
- DevOps: cópia diária do backup do banco fora da VM, criptografada com age e enviada ao Object Storage da Oracle com retenção travada (#302, ADR 0014)
- DevOps: observabilidade com Grafana Cloud: agente Alloy na VM com métricas da VM e dos contêineres, logs de todos os serviços sem IP e e-mail, e traces da API com OpenTelemetry (#51, ADR 0017)
- DevOps: plataforma de gerenciamento dos contêineres com Portainer CE em `painel.<domínio>`, só pelo Caddy e sem porta publicada, com o administrador criado na subida (#248, ADR 0018)
- DevOps: teste de carga com cenários de 100, 1.000 e 10.000 requisições (`loadtest/k6-carga.js`) e análise dos resultados em `loadtest/README.md`: o limite por IP barra a carga primeiro, e o gargalo é a CPU da VM (#52)
- DevOps: teste de restauração do backup (`scripts/testar-restauracao.sh`), que abre o backup criptografado e o restaura num Postgres descartável, contando as linhas de cada tabela; o backup de 08/12/2026 voltou íntegro (#249)
- DevOps: painel do Grafana versionado em `grafana/painel-sisgep.json`, com CPU, memória, disco e rede da VM, CPU, memória e disco dos contêineres, requisições, duração e erros da API e erros nos logs (#51)

### Alterado
- Backend: em produção, o log de acesso registra só erros (status 400 ou mais) e escritas, e não mais toda leitura que deu certo. Cada linha passava pelo Docker e pelo agente de observabilidade, disputando a CPU da VM. `LOG_ACESSO=tudo` no `.env` volta a registrar toda requisição, sem novo deploy (recomendação 2 do `loadtest/README.md`)
- Testes: cobertura mínima do frontend sobe de 70% para 90%, a mesma do backend e do serviço de dados, e passa a conferir statements (92,6% medidos; 97,2% de linhas), com testes novos de documentos e união de PDFs, Controle de Acesso, perfil da equipe, filtros e paginação do rebanho, alertas do painel, reconexão no F5, conta sem UEP, períodos prontos de relatório e respostas do login com Google
- Backend: excluir um insumo passa a ser exclusão lógica, como nas UEPs (ADR 0008): ele some da lista, dos alertas e das compras, mas o histórico de movimentações continua nos relatórios (marcado "(excluído)"); `GET /api/ueps/:uepId/insumos/excluidos` e `POST /api/ueps/:uepId/insumos/:id/restaurar` (migration 022)
- Testes do backend: os comandos de operação da VM (`redefinir-senha.js` e `conta-diretoria.js`, com a senha pelo terminal ou por `NOVA_SENHA`), os padrões da conexão com o Postgres e o log de SQL em desenvolvimento passam a ter testes; `src/db` sai de 66% para 98,5% de linhas e `src/config` de 78% para 97% de ramos
- Documentação: escopo do serviço de dados registrado no ADR 0019 (só `GET /health`); o gate de 90% passa a dizer que mede a saúde e a subida, não regra de negócio, e rota nova só entra com testes de sucesso, erro de entrada e banco indisponível (#168)
- Testes: cobertura mínima exigida no CI sobe para 70% de linhas no frontend (hoje ~78%, com testes novos de cadastro de animal, movimentação de estoque, envio de documento, novo integrante, novo acesso de Professor e relatórios) e para 90% no serviço de dados (hoje 100%) (#246)
- Frontend: o nginx deixa de registrar como erro cada arquivo inexistente (`log_not_found off`); os robôs que testam `/.env`, `/.git/config` e afins só aparecem como 404 no log de acesso (#51)
- DevOps: o painel do Grafana busca só erros de verdade (nível error ou pior no log de cada serviço, ou resposta 5xx), em vez de qualquer linha com "erro" no texto (#51)
- Backend: ESLint atualizado para a versão 10 (#313)
- Documentação: README e Wiki conferidos com o código atual: versões (Node 25 nas imagens, 22 no CI), serviço de dados só com `/health`, Cloudflare, Alloy e Portainer na arquitetura, job `test-frontend` e CodeQL na esteira, MER com as tabelas das migrações 009 a 021, metas de cobertura atuais e sessão de 2 h renovada até 12 h

### Corrigido
- Backend: limites por IP folgados para a turma que sai pelo mesmo IP do campus. O teto geral passa de 600 para 3000 requisições por minuto, e o bloqueio de login por IP passa de 20 para 200 erros em 15 minutos. Antes, numa aula ou apresentação, algumas dezenas de pessoas clicando juntas ou umas poucas senhas erradas travavam a sala inteira. O limite de 5 erros por conta não muda
- Testes: a cobertura do frontend perdia o que rodava antes de um F5 (`page.reload`) ou de um novo `page.goto` no mesmo teste, porque o Chromium só devolve a cobertura do script carregado no momento; agora a coleta é somada antes de cada recarga (82,5% medidos com os mesmos testes, contra 80,8% antes)
- Frontend: apontamentos de qualidade do CodeQL: condição sempre igual ao montar os filtros das movimentações (os endereços gerados não mudam) e função sem uso nos testes (#315)

## [0.5.0] - 2026-12-05

Correções do relatório de segurança de 30/11/2026 (CONS-01 a CONS-38) e endurecimento da produção.

### Segurança
- Backend: correções do relatório de segurança de 30/11 (CONS-01 a CONS-38, parte de backend); decisões nos ADRs 0006 a 0009
- Backend: trilha de auditoria somente inserção de logins e escritas (`GET /api/auditoria`)
- Backend: limite de tentativas de login por conta e por IP, login com tempo e mensagem constantes
- Backend: conta semente com senha padrão não entra em produção
- Backend: sessão revogável (`sessao_versao`), `POST /api/auth/logout` e JWT só em HS256
- Backend: Diretoria confirma a própria senha para trocar a de outra pessoa; titular avisado por e-mail
- Backend: autocadastro público desligado
- Backend: exclusão lógica de UEP com confirmação, impacto e restauração
- Backend: UEPs visíveis só para quem tem acesso; responsável precisa ser Professor; validação dos campos
- Backend: atividades editadas só por quem tem vínculo, sem registros duplicados
- Backend: status reprodutivo com transições definidas e óbito/venda sem volta
- Backend: política de senha, teto nas listagens, limite de relatórios por minuto, cabeçalhos de segurança, CORS conferido, rotas canônicas e mensagens sem enumeração
- Backend: PDF repetido recusado no envio de documentos
- Backend: responsável pela UEP precisa ter vínculo com ela; aviso por e-mail às outras contas da Diretoria em exclusão de UEP e troca de senha de Professor
- CI: Trivy passa a barrar vulnerabilidades HIGH com correção disponível e a action fica fixada por commit
- CI: SAST com Semgrep bloqueante no backend, no serviço de dados e no frontend
- CI: gate de SCA, varredura de segredos (Gitleaks) e DAST (OWASP ZAP) em `security.yml`
- DAST: ZAP baseline no frontend e na API, com relatórios publicados em `docs/seguranca`
- Testes de segurança com coleção Bruno (autenticação, autorização e injeção)
- Token JWT expirado do histórico (`loadtest/resultado.json`) registrado em `.gitleaksignore`
- Backend: `DB_PASSWORD` obrigatório em produção, e valores de parâmetros SQL não são mais gravados no log de erro
- Seed: em produção não cria nem mantém contas demo com senha padrão
- Imagem do backend sem npm, yarn e corepack, e container executado sem root
- Frontend: imagem base atualizada para `nginx:1.29-alpine` (libxml2 HIGH; Alpine 3.21 sem suporte)
- Frontend: dados vindos da API escapados antes de irem para o `innerHTML`, e `textContent` onde o conteúdo é texto puro (XSS armazenado)
- Dependências: alertas moderate do `minimatch`/`glob` corrigidos via `overrides` (frontend e backend)
- Produção: cabeçalhos de segurança no proxy (HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), CSP em Report-Only no frontend e remoção de `Server`, `X-Powered-By` e `Via`
- Produção: nginx do frontend deixa de revelar a versão (`server_tokens off`)
- Produção: frontend, backend e serviço de dados não publicam mais porta; só o proxy expõe 80 e 443
- Produção: CSP duplicada da API retirada do proxy, já que o backend envia a 
- API: teto global de requisições por IP, com resposta 429 e cabeçalhos `RateLimit-*`, configurável por ambiente
- Backend: senha definida por outra pessoa deixa de valer no primeiro login com Google, e as sessões abertas caem; conta já vinculada a outra conta Google responde 403 (migration `021`)
- Sessão em cookie `HttpOnly`, `Secure` e `SameSite=Strict` no lugar do token no `localStorage`; a API recusa escritas com `Origin` fora de `CORS_ORIGINS` e "Sair" encerra a sessão na API (ADR 0010)
- Frontend: CSP sem `'unsafe-inline'` também nos estilos: os 131 `style="..."` viraram classes, sem mudança visual, e o botão do Google, cujo SDK injeta estilo inline, foi isolado em `google-login.html`, num iframe com CSP própria (#283, ADR 0011)
- Frontend: CSP passa a bloquear (sai do Report-Only) e os scripts ficam sem `'unsafe-inline'`: os handlers `onclick="..."` viraram ações por `data-*` com lista fixa de funções, e o SDK do Google é carregado pelo `script.js`; os testes do front rodam com a mesma CSP e falham em qualquer bloqueio (#170)
- Backend: envio de PDFs limitado a 30 por hora por conta (429) e cota de 200 MB por conta (413), configuráveis por `UPLOADS_POR_HORA` e `DOCUMENTOS_COTA_MB`
- Produção: o Caddy redireciona HTTP para HTTPS sempre para o domínio publicado, sem usar o `Host` recebido, e fecha a conexão de qualquer outro `Host` (CONS-24)
- Backend: token de sessão de 2 h, renovado no cookie enquanto a pessoa usa o sistema, com teto de 12 h desde o login (`JWT_EXPIRES_IN`, `SESSAO_MAXIMA_HORAS`; #166, CONS-27, ADR 0012)
- Frontend: fontes Rawline e Open Sans servidas pelo próprio site, sem CSS do CDN do gov.br nem do Google Fonts; a CSP passa a aceitar estilos e fontes só de `'self'` (#284, CONS-25)
- Frontend: o HTML publicado não traz mais comentários sobre perfis e rotas da API, com teste que reprova a volta (#174); o `script.js` não leva mais um endereço local da API como reserva, e o nginx redireciona `/js` e `/css` com caminho relativo, sem trocar `https` por `http` (CONS-23, CONS-25)

### Adicionado
- Backend: recuperação de senha por e-mail (`/api/auth/esqueci-senha` e `/api/auth/redefinir-senha`), usada pela tela "Esqueci minha senha"
- Backend: troca da própria senha (`PATCH /api/users/me/senha`) e autoexclusão de conta (`DELETE /api/users/me`)
- Backend: comando no servidor para listar, criar, desativar e reativar contas da Diretoria, com registro na auditoria (`src/db/conta-diretoria.js`; CONS-16, ADR 0013)
- Backend: Diretoria lista contas de equipe sem professor e a própria Diretoria
- Testes: login com Google coberto e cobertura mínima do backend subiu para 90%; regressão de upload acima de 10 MB e multipart malformado
- CI/CD: imagens multiplataforma (amd64 e arm64) publicadas no GHCR
- CD: tag, release e imagens versionadas geradas a cada merge na `main`
- CI: badges de cobertura (linhas e branches) gerados automaticamente, e CI e CD separados em workflows distintos
- Backend: comando para redefinir a senha de uma conta no servidor
- Backend: acompanhamento da agenda do calendário de atividades
- Frontend: melhorias de navegação, sessão, calendário, confirmações, recuperação de senha e layout mobile
- Docs: decisões de arquitetura em `docs/adr`, DoD no template de PR e diagrama de arquitetura no README
- Produção: rotação de logs dos contêineres (10 MB por arquivo, 3 arquivos)

### Corrigido
- Frontend: depois de um deploy o navegador podia juntar o `index.html` novo com um `style.css` antigo do cache e quebrar as telas; o nginx passa a mandar `Cache-Control: no-cache`, e HTML, CSS e JS são sempre conferidos com o servidor (304 quando nada mudou); o `index.html` carrega `style.css?v=...` e `script.js?v=...` para descartar a cópia antiga uma vez
- Frontend: a cobertura mínima de 55% nos testes do front nunca reprovava o CI (o código de saída ficava 0); agora reprova, e também quando nenhuma linha é medida
- Frontend: painel mostra alertas reais de estoque
- Frontend: removido bloco de CSS duplicado que quebrava o lint
- Compose: backend e data aguardam o Postgres ficar saudável (TCP) antes de iniciar
- CI: Trivy analisa as três imagens mesmo se uma falhar, e o cache do buildx só é gravado no push
- CI: checkout com histórico completo no job de segredos, e relatório baixável no job de SCA
- CI: base de vulnerabilidades do Trivy configurada por `TRIVY_DB_REPOSITORY` — a entrada `db-repository` não existe na action e era ignorada em silêncio
- CI/CD: todos os passos do Trivy baixam a base pelo GHCR; o passo HIGH do CI e os dois passos do CD ainda usavam o mirror público, que tem limite de requisições

### Alterado
- Backend: passada de clean code (comentários e nomes)

## [0.4.0] - 2026-11-18

Entrega da Segunda Unidade (Sprints 3 a 15).

> **Sem imagem `0.4.0` no GHCR:** a execução do CI/CD da tag `v0.4.0` (Actions, run 44230386732) parou no job `lint`, com 252 erros do Stylelint no CSS do frontend, e os jobs de build e publicação nem rodaram. O CSS foi corrigido no PR #127 e a release automática entrou no PR #126, ambos na mesma madrugada; a `v0.4.1` foi a primeira versão do marco com imagem publicada. Desde então, toda versão tem tag, release e imagem com o mesmo número.

### Segurança
- Sprint 3: `JWT_SECRET` passa a ser obrigatório em produção (o backend não sobe com o valor de exemplo)
- Sprint 3: cada requisição confere se a conta do token ainda existe e está ativa, e usa o papel atual do banco
- Sprint 4: isolamento por UEP no backend — dados em `/api/ueps/:uepId/*` (animais, estoque, compras) só para quem tem acesso à UEP (Diretoria: todas; Professor: as concedidas; equipe: a própria), senão 403
- Sprint 4: criar, editar e excluir UEP passa a ser exclusivo da Diretoria (ADMIN)
- Sprint 5: animais de outra UEP não são mais alcançáveis pela rota de um setor (`/ueps/:uepId/animais/:id` → 404) e as rotas da raiz (`/api/animais`) só mostram as UEPs do usuário
- Dependências com alerta do Dependabot atualizadas — `google-auth-library` 9 → 10 no backend e `flask` 3.0.3 → 3.1.3 no serviço de dados
- Sprint 10: `proxy-addr` atualizado para 2.0.8 (CVE-2026-90711)
- Sprint 13: `npm audit fix` nas dependências de produção do backend (body-parser/qs); XLSX gerado sem exceljs para não trazer pacotes com vulnerabilidade
- Sprint 14: token JWT exposto em `loadtest/resultado.json` foi removido do repositório, o `JWT_SECRET` de produção foi rotacionado e o arquivo passou a ser ignorado no `.gitignore`
- Sprint 14: HTTPS com certificado Let's Encrypt no proxy reverso e portas diretas da aplicação (3000, 5000 e 8080) fechadas no firewall
- Sprint 15: vulnerabilidade alta (`source-map-js`) corrigida nas dependências do frontend (PRs #122 e #100)

### Corrigido
- Sprint 3: login aceita o e-mail com maiúsculas/espaços; JSON malformado no corpo devolve 400 em vez de 500; senha mínima de 6 caracteres também no autocadastro
- Sprint 4: id de UEP inválido (`/ueps/abc`) e filtros fora do enum devolvem 400 em vez de 500
- Sprint 5: PATCH de animal consegue limpar campos opcionais (ex.: apagar as observações); filtros do censo validados (400); brinco/SISBOV repetido devolve 409 com mensagem clara; data de nascimento futura é recusada
- Sprint 6: datas (`DATE`) passam a sair da API como `AAAA-MM-DD`, sem depender do fuso do servidor
- Sprint 10: quantidades com mais de 3 casas decimais e movimentações com data futura são recusadas (antes eram arredondadas em silêncio ou geravam 500)
- Sprint 11: `.env.prod.example` atualizado (`IMAGE_TAG`, `CORS_ORIGINS`, `APP_DOMAIN`) e com aviso de que o `.env` não executa comandos

### Alterado
- Sprint 14: origens de CORS do backend configuráveis por `CORS_ORIGINS` (padrão: localhost), exigidas no `docker-compose.prod.yml`
- README atualizado com a documentação do marco, o CI/CD, a execução e o deploy de produção com proxy reverso
- Sprint 14: calendário de atividades do frontend passa a ser exibido em formato de agenda (PR #124)

### Adicionado
- Sprint 3: `backend/src/app.js` separado do `index.js` (base para testes de integração) e rota `GET /api/health`
- Sprint 4: contas de demonstração já nascem vinculadas (Professor demo com todas as UEPs; Técnico/Estagiário/Aluno demo na equipe dele)
- Sprint 6: atributos genéticos dos animais — grau de sangue, pai e mãe (genealogia, `GET .../animais/:id/genealogia`), idade em meses e estágio de vida (CRIA/RECRIA/ADULTO) calculados; censo por estágio e filtro `?estagioVida=`
- Sprint 6: regra de coerência entre categoria, sexo e fase reprodutiva (ex.: VACA exige fêmea; macho não fica PRENHE/LACTANTE/VAZIA)
- Sprint 7: regra de disponibilidade do animal no setor — todo indisponível tem motivo (VENDIDO, OBITO, TRANSFERIDO, EM_TRATAMENTO, QUARENTENA, RESERVADO, DESCARTE, OUTRO) e data; animal em DESCARTE nunca fica disponível; resumo em `GET .../animais/disponibilidade` e filtro `?motivoIndisponibilidade=`
- Sprint 10: controle de estoque de insumos — `GET/POST /api/ueps/:uepId/insumos` e `GET/POST /api/ueps/:uepId/estoque/movimentacoes` (tabelas `insumos` e `estoque_movimentacoes`)
- Sprint 10: `GET/PATCH /api/ueps/:uepId/insumos/:id` para consultar e editar o cadastro do insumo (nome, unidade, estoque mínimo, consumo médio); o saldo continua mudando só por movimentação
- Sprint 10: VM em nuvem (IaaS) na Oracle Cloud com Docker e Docker Compose, IP público reservado e swap para a memória limitada
- Sprint 11: deploy conteinerizado na VM a partir das imagens do GHCR e proxy reverso Caddy com HTTPS automático (`Caddyfile` e `docker-compose.proxy.yml`, domínio configurável por `APP_DOMAIN`)
- Sprint 11: regra de alerta de nível crítico de estoque (CRITICO = saldo no mínimo ou abaixo; ATENCAO = acaba em menos de 7 dias). Insumos saem com `nivel_alerta` e `previsao_dias`; novos `GET /api/ueps/:uepId/estoque/alertas` e `GET /api/estoque/alertas` (painel com as UEPs do usuário); compras passa a usar a mesma regra
- Sprint 12: necessidades de compra por UEP — `GET /api/ueps/:uepId/compras/necessidades?dias=` (insumos e rebanho consolidados)
- Sprint 12: cobertura mínima de 70% também no serviço de dados (`pytest-cov`) no CI
- Sprint 13: módulo de relatórios do gestor — `POST /api/relatorios/:tipo/gerar` em PDF ou Excel (.xlsx) para censo geral, status reprodutivo, movimentação de estoque (por período) e necessidades de compra; só Diretoria
- Sprint 13: documentos (notas fiscais e outros PDFs) — upload até 10 MB guardado no Postgres, listagem, download, remoção e `POST /api/documentos/unir` (junta documentos e relatórios gerados na hora em um PDF), no contrato que o front da Sprint 13 já usa
- Sprint 14: calendário de atividades dos animais — `GET/POST /api/ueps/:uepId/atividades` e `PATCH/DELETE .../atividades/:id` (gestação, vermífugo, vacina, aula de manejo, outro), no contrato que o front já usa; qualquer perfil da UEP registra, Professor ou autor altera
- Sprint 14: testes de integração da API contra Postgres real (`backend/test/integration`) e `npm run test:coverage` (c8) com mínimo de 70% — hoje ~97% de linhas; o CI roda no job de migrações e publica o relatório como artefato
- Sprint 14: teste de carga básico com k6 (`loadtest/k6-smoke.js`): 10 usuários virtuais por 80 s, 0% de falhas e p95 de 142 ms
- Sprint 15: tela de controle de insumos e ração (Sprint 10), coluna Observação no estoque e modais com tema claro (Sprint 12), relatórios em PDF e união de PDFs das notas fiscais (Sprint 13) e aba Calendário de atividades com ajustes de acessibilidade (Sprint 14)
- Sprint 15: Dependabot passa a monitorar também as dependências npm do frontend
- Sprint 15: Guia de Segurança e Privacidade na Wiki (dados tratados, LGPD, controles, riscos conhecidos e resposta a incidentes)

PRs: #91, #98, #99, #100, #101, #102, #103, #105, #106, #107, #108, #109, #110, #111, #112, #113, #114, #115, #116, #117, #118, #121, #122, #124

## [0.3.0] - 2026-09-30

Entrega do Marco da Primeira Unidade.

### Adicionado
- Documentação completa na Wiki: Documento de Visão, Análise de Concorrência, Arquitetura e Modelagem de Dados, Modelagem de Ameaças, Guia de Boas Práticas de Desenvolvimento Seguro, Guia de Execução/Configuração/Deploy/Operação
- `docker-compose.prod.yml`: usa as imagens publicadas no GHCR em vez de build local
- Healthcheck e `depends_on: condition: service_healthy` em todos os serviços

PRs: #89

## [0.2.0] - 2026-09-23

### Adicionado
- Hierarquia de perfis Diretoria > Professor > Equipe no controle de acesso
- Professor pode ter acesso a mais de uma UEP simultaneamente
- Login com Google restrito a contas institucionais IFPE
- Tags semver das imagens publicadas no GHCR

PRs: #78, #79

## [0.1.0] - 2026-09-23

Marco da Primeira Unidade.

### Adicionado
- Estrutura inicial do monorepo (frontend, backend, data), Docker Compose e esteira de CI/CD inicial
- Protótipo SISGEP: login único, seleção de perfil e setor/UEP, controle de acesso da Diretoria
- Endpoint de autocadastro de usuário (`POST /api/auth/register`)
- Seed de UEPs e de animais de teste para ambiente de desenvolvimento
- Conta de demonstração por perfil de usuário
- Censo de animais por raça, com paginação na listagem
- Modal de cadastro de animal, com detalhe/edição/remoção por usuário e UEP
- Login com Google (Identity Services)
- Smoke test de integração real e lint real do frontend no CI
- Esteira de CI/CD consolidada em workflow único: lint, build, testes, automação de migrações, build/scan/push de imagem
- Templates de issue, PR e Dependabot

### Corrigido
- Vulnerabilidades críticas apontadas pelo Trivy nas imagens Docker
- Migrações do banco rodando automaticamente antes de iniciar o backend
- Escopo de UEP na busca por identificador (era `OR`, corrigido para `AND`)
- Diversos ajustes de frontend: handlers de login/cadastro, exibição do censo, payload de cadastro de animal
- CVE do `tar` no Dockerfile do backend

PRs: #1, #13, #15, #16, #19, #21, #61, #62, #63, #66, #67, #68, #69, #70, #75, #76, #78, #79, #89