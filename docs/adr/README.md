# Registros de Decisão de Arquitetura (ADRs)

Cada arquivo desta pasta registra uma decisão de arquitetura do SISGEP: o contexto que levou a ela, o que foi decidido e as consequências, boas e ruins. Um ADR aceito não é apagado: se a decisão mudar, escreve-se um ADR novo que o substitui e o antigo passa a apontar para ele.

| Nº | Decisão | Status |
| --- | --- | --- |
| [0001](0001-autenticacao-jwt.md) | Autenticação stateless com JWT e conferência da conta a cada requisição | Aceito, complementado pelo 0006 |
| [0002](0002-postgresql.md) | PostgreSQL 16 como banco único, com migrations SQL próprias | Aceito |
| [0003](0003-servico-de-dados-flask.md) | Serviço de dados separado em Python/Flask | Aceito, revisado pelo 0019 |
| [0004](0004-deploy-vm-oracle-caddy.md) | Deploy em VM da Oracle Cloud com Docker Compose e Caddy | Aceito |
| [0005](0005-observabilidade.md) | Observabilidade por logs em stdout e healthchecks | Substituído por 0017 |
| [0006](0006-sessao-revogavel-e-protecao-do-login.md) | Sessão revogável e proteção do login | Aceito |
| [0007](0007-trilha-de-auditoria.md) | Trilha de auditoria somente inserção | Aceito, complementado pelo 0020 |
| [0008](0008-exclusao-logica-de-ueps.md) | Exclusão lógica de UEP com confirmação no backend | Aceito |
| [0009](0009-entrada-de-contas-e-registro-de-atividades.md) | Entrada de contas sem autocadastro e registro de atividades pela equipe | Aceito |
| [0010](0010-sessao-em-cookie-httponly.md) | Sessão em cookie HttpOnly | Aceito |
| [0011](0011-csp-estrita-e-botao-do-google-isolado.md) | CSP estrita nos estilos e botão do Google isolado | Aceito |
| [0012](0012-sessao-curta-renovada-pelo-uso.md) | Sessão curta renovada pelo uso | Aceito |
| [0013](0013-contas-da-diretoria-pelo-servidor.md) | Contas da Diretoria geridas pelo servidor | Aceito |
| [0014](0014-backup-fora-da-vm.md) | Backup criptografado fora da VM | Aceito |
| [0015](0015-pdf-sem-conteudo-ativo.md) | PDFs com conteúdo ativo recusados no envio | Aceito |
| [0016](0016-cloudflare-na-frente-da-vm.md) | Cloudflare na frente da VM | Aceito |
| [0017](0017-observabilidade-com-grafana-cloud.md) | Observabilidade com Grafana Cloud | Aceito |
| [0018](0018-portainer-para-gerenciar-os-conteineres.md) | Portainer para gerenciar os contêineres | Aceito |
| [0019](0019-escopo-do-servico-de-dados.md) | Escopo do serviço de dados: só saúde, com cobertura que diz o que mede | Aceito |
| [0020](0020-auditoria-transacional-nas-acoes-criticas.md) | Auditoria na mesma transação das ações críticas e migração que recusa senha padrão | Aceito |
| [0021](0021-contas-desativadas-em-vez-de-apagadas.md) | Contas são desativadas, nunca apagadas | Aceito |
| [0022](0022-administrador-geral.md) | Administrador geral (SUPERADMIN) | Aceito |
| [0023](0023-pedido-de-acesso-de-estudante.md) | Pedido de acesso de estudante no primeiro login com Google | Aceito |

## Como escrever um ADR novo

1. Copie o modelo abaixo para `NNNN-titulo-curto.md`, com o próximo número livre.
2. Abra o PR com o ADR junto da mudança que ele justifica (ou antes dela, com status **Proposto**).
3. Acrescente a linha na tabela acima.

```markdown
# NNNN. Título da decisão

- **Status:** Proposto | Aceito | Substituído por NNNN | Descontinuado
- **Data:** AAAA-MM-DD

## Contexto
Qual problema ou restrição exigiu uma decisão? Que forças estavam em jogo?

## Decisão
O que foi decidido, de forma direta.

## Alternativas consideradas
O que mais foi avaliado e por que não foi escolhido.

## Consequências
O que fica mais fácil, o que fica mais difícil e quais riscos ficam aceitos.
```
