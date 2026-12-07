# 0017. Observabilidade com Grafana Cloud

- **Status:** Aceito
- **Data:** 2026-12-07
- **Substitui:** [0005](0005-observabilidade.md)

## Contexto

A #51 pede um painel com métricas de CPU, memória e disco da VM e dos contêineres, e com os logs e traces da aplicação. Hoje a equipe só lê logs por SSH (`docker compose logs`) e não tem histórico de uso nem de latência. O ADR 0005 propunha ficar só com logs, healthchecks e um monitor de uptime, porque a VM (956 MiB de RAM, já usando swap) não comporta Grafana, Loki e Tempo.

## Decisão

- **Painéis e armazenamento no Grafana Cloud, plano gratuito.** A VM roda só um coletor; o Grafana, o banco de métricas (Prometheus), os logs (Loki) e os traces (Tempo) ficam no Grafana Cloud, com 14 dias de retenção.
- **Um agente na VM: Grafana Alloy** (`alloy/config.alloy`, `docker-compose.observabilidade.yml`), com limite de 200 MB de memória. Ele:
  - lê CPU, memória, disco e rede da VM (node exporter embutido) e CPU, memória e disco dos contêineres (cAdvisor embutido, direto dos cgroups, que não trazem a rede de cada contêiner), a cada 60 s, e só envia as séries usadas nos painéis. Cada contêiner aparece pelo ID curto (`container_id`, o CONTAINER ID do `docker ps`), também presente nos logs;
  - lê o stdout de todos os contêineres;
  - recebe os traces da API por OTLP;
  - envia tudo ao Grafana Cloud por um único endpoint OTLP, com um token que só escreve.
- **Traces na API com OpenTelemetry** (`backend/src/telemetria.js`): spans do HTTP, do Express e do Postgres, carregados com `node --import` antes do app. Sem `OTEL_EXPORTER_OTLP_ENDPOINT`, o módulo não faz nada; o healthcheck não gera spans.
- **Dados pessoais saem antes de deixar a VM.** No agente:
  - logs: IP no início das linhas de acesso, no aviso do limite global e nos logs do Caddy vira `<ip>`; e-mails viram `<email>`;
  - traces: saem o IP e a porta de quem acessou e a query string; e-mails nos atributos viram `<email>`;
  - as consultas SQL já saem sem os valores dos parâmetros.
- **Docker lido por um proxy somente leitura** (`docker-proxy`): o agente consulta contêineres e logs por um proxy que só aceita GET, em vez de montar o `docker.sock`, que daria controle total do Docker.
- **Opcional:** tudo fica num arquivo de compose à parte, que só entra quando está no `COMPOSE_FILE` do `.env`. Sem ele, a produção roda como antes.

## Alternativas consideradas

- **Grafana, Loki e Tempo na própria VM:** não cabem na memória. Voltam a ser opção numa VM maior (Ampere A1 do plano gratuito da Oracle, até 24 GB), sem dados com terceiros.
- **Só logs, healthchecks e monitor de uptime (ADR 0005):** não cumpre a #51, sem painel, histórico nem traces.
- **Montar o `docker.sock` direto no agente:** mais simples, mas quem comprometesse o agente controlaria todos os contêineres da VM.
- **Métricas dos contêineres com o nome, pelo Docker:** o cAdvisor do Alloy só identifica os contêineres do Docker com o socket do containerd, que não passa pelo proxy e dá o mesmo controle do `docker.sock`. Ficou o ID curto: o nome se encontra com `docker ps` ou pelo mesmo `container_id` nos logs, e o ID muda quando o contêiner é recriado num deploy.

## Consequências

- **Positivas:** painéis de CPU, memória, disco e rede da VM e de CPU, memória e disco de cada contêiner, busca nos logs de todos os serviços e o caminho de cada requisição da API até o banco, sem custo.
- **Negativas:**
  - o agente usa até 200 MB numa VM que já usa swap; a API ganha algumas dezenas de MB com o OpenTelemetry;
  - logs e traces saem da VM para um terceiro (Grafana Labs). Os filtros tiram IP, e-mail e query string, mas um dado pessoal num formato não previsto pode passar. Ao acrescentar logs, não escreva dados pessoais neles;
  - o plano gratuito tem limites (séries de métricas, volume de logs e traces). Passando deles, o Grafana Cloud descarta o excedente; a aplicação não é afetada.
- **Se o Grafana Cloud sair do ar ou a conta for perdida:** a aplicação continua funcionando, e só a observabilidade para. Para desligar, tire o `docker-compose.observabilidade.yml` do `COMPOSE_FILE` e rode `docker compose up -d --remove-orphans`.
