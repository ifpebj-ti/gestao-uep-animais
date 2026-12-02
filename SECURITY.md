# Política de segurança

## Versões suportadas
Apenas a versão mais recente (branch `main` e imagens `latest` no GHCR) recebe correções de segurança.

## Como reportar uma vulnerabilidade
**Não abra uma issue pública** com detalhes de uma falha.

Use o reporte privado do GitHub: aba **Security → Report a vulnerability**
([abrir](https://github.com/ifpebj-ti/gestao-uep-animais/security/advisories/new)).

Inclua: descrição, passos para reproduzir, impacto e a versão ou URL afetada.

## O que esperar
- Confirmação do recebimento em até 3 dias úteis.
- Falhas críticas e altas entram na sprint corrente; as demais, no backlog com prioridade.
- Quando a correção for publicada, o reporte é fechado e a mudança registrada no [CHANGELOG](./CHANGELOG.md).

## Escopo
Dentro do escopo: o código deste repositório, as imagens publicadas no GHCR e a aplicação em `https://uepanimais.me`.
Fora do escopo: engenharia social, ataques de negação de serviço e falhas em serviços de terceiros.

## Controles já existentes
Semgrep (SAST), Trivy (imagens), Gitleaks (segredos), OWASP ZAP (DAST), SCA e Dependabot, executados no CI.
Detalhes na Wiki: Guia de Segurança e Privacidade e Modelagem de Ameaças.