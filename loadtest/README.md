# Teste de carga (k6)

Mede se a API em produção suporta carga baixa, média e alta, onde aparecem os
gargalos e qual componente falha primeiro (#52).

| Script | Para quê |
|---|---|
| `k6-carga.js` | Os três cenários abaixo, com resumo no terminal e o resultado completo em `loadtest/resultado-*.json` (fora do Git) |
| `k6-smoke.js` | Fumaça rápida: poucos usuários por 80 s, para conferir que a API responde depois de um deploy |

## Cenários

Cada requisição é um GET autenticado, alternando entre as telas mais usadas:
perfil (`/users/me`), setores (`/ueps`), animais da UEP, censo, insumos e
alertas de estoque. O teste não grava nada.

| Cenário | Requisições | Usuários simultâneos | Representa |
|---|---|---|---|
| `baixa` | 100 | 5 | uso normal de um setor |
| `media` | 1.000 | 20 | uma turma usando ao mesmo tempo |
| `alta` | 10.000 | 100 | pico muito acima do uso real, para achar o limite |

Metas: menos de 1% de falhas e p95 abaixo de 800 ms.

## Como rodar

Do computador (não da VM: o k6 disputaria a única vCPU com a API), com o
[k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) instalado. Use uma
conta de **Aluno** com acesso a uma UEP que tenha animais e insumos.

No PowerShell, na pasta do repositório (a senha não aparece na tela nem fica
no histórico):

```powershell
$env:K6_EMAIL = "conta.de.teste@ifpe.edu.br"
$s = Read-Host "Senha" -AsSecureString; $env:K6_SENHA = [Net.NetworkCredential]::new('', $s).Password
k6 run -e CENARIO=baixa loadtest/k6-carga.js
```

### Roteiro

1. **Com o limite padrão da API** (3000 requisições por IP por minuto desde
   17/12/2026; era 600 na execução abaixo): rodar `baixa` e `media`.
2. **Com o limite aumentado**, para medir a capacidade real. Na VM, na pasta do
   projeto, acrescentar `LIMITE_GLOBAL_MAXIMO=100000` ao `.env` e rodar
   `docker compose up -d backend`. Rodar `media` e `alta` de novo, com o painel
   do Grafana aberto (`grafana/painel-sisgep.json`) e, na VM,
   `docker stats` para acompanhar CPU e memória.
3. **Voltar o limite:** tirar a linha do `.env` e rodar
   `docker compose up -d backend`. Conferir com
   `docker compose exec backend printenv LIMITE_GLOBAL_MAXIMO` (deve mostrar 3000).

O teste sai pela Cloudflare como um usuário comum. Se ela começar a responder
com desafio (status 403), pare e anote: é a proteção contra DDoS agindo.

## Resultados

Execução de 07/12/2026, à noite, de uma conexão residencial, passando pela
Cloudflare como um usuário comum, com o limite padrão da API (600 requisições
por IP por minuto). Conta de Aluno, VM E2.1.Micro (2 vCPUs com 1/8 de OCPU
garantido, 956 MiB de RAM e 2 GiB de swap).

| Cenário | Duração | Vazão | Falhas | Mediana | p95 | p99 | Máximo |
|---|---|---|---|---|---|---|---|
| `baixa` (100 req., 5 usuários) | 11,3 s | 8,8 req/s | 0% | 310 ms | 1.231 ms | 1.517 ms | 1.527 ms |
| `media` (1.000 req., 20 usuários) | 26,0 s | 38,4 req/s | 47,3% (473 respostas 429) | 408 ms | 1.095 ms | 1.409 ms | 1.782 ms |
| `alta` (10.000 req., 100 usuários) | 208,8 s | 47,9 req/s | 76,3% (7.633 respostas 429) | 702 ms | 7.405 ms | 12.494 ms | 19.834 ms |

Nenhum cenário teve erro 5xx: a API ficou lenta, mas não caiu.

Tempo por rota no cenário `baixa` (mediana / p95):

| Rota | Mediana | p95 |
|---|---|---|
| `/api/users/me` | 298 ms | 1.144 ms |
| `/api/ueps` | 271 ms | 1.045 ms |
| `/api/ueps/:id/animais` | 333 ms | 1.288 ms |
| `/api/animais/censo` | 315 ms | 837 ms |
| `/api/ueps/:id/insumos` | 332 ms | 1.353 ms |
| `/api/ueps/:id/estoque/alertas` | 309 ms | 1.133 ms |

No painel do Grafana (`grafana/painel-sisgep.json`), durante os testes:

- **CPU:** no pico, ~40% de uso, sendo **25% de *steal***, tempo em que a VM
  tinha trabalho, mas o hipervisor da Oracle não entregou CPU;
- **carga (load average):** até 4,4 numa VM de 2 vCPUs, com processos na fila;
- **contêineres:** nenhum passou de ~0,25 núcleo. O que mais subiu foi o
  `docker-proxy`, por onde o agente lê os logs (uma linha por requisição);
- **memória:** de 300 a 425 MiB disponíveis; swap de ~500 para 563 MiB e
  iowait de até 8%;
- **durante o cenário `alta`, as métricas pararam por ~5 minutos:** sem CPU,
  nem o agente de observabilidade conseguiu coletar e enviar.

Uma primeira execução do `media` não teve nenhum 429, apesar de passar de 600
requisições por minuto: o limite conta em janelas fixas de 60 s, e a execução
atravessou a virada da janela, ficando com menos de 600 em cada uma.

Não foi medida a carga com o limite desligado: a tentativa não chegou a
rodar, porque a API ainda estava reiniciando depois da mudança do limite.

## Gargalos e componente que falha primeiro

- **A carga baixa é atendida, sem erros, mas acima da meta de tempo:** p95 de
  1,2 s para uma meta de 800 ms. Todas as rotas têm o mesmo tempo, inclusive
  as mais simples (`/users/me`, `/ueps`), então não há uma consulta pesada: o
  custo é fixo, de cada requisição, e vem da CPU da VM.
- **O primeiro a barrar a carga é o limite por IP**, de propósito: a partir de
  ~600 requisições por minuto vindas do mesmo IP, a API responde 429. Na
  carga média, quase metade das requisições foi recusada assim. Usuários reais
  vêm de IPs diferentes, mas no campus a turma inteira sai pelo mesmo IP.
  Por isso, em 17/12/2026 o padrão subiu para 3000 por minuto, acima do que a
  VM atende: na sala, quem segura a carga passa a ser a VM, e não o limite.
- **O primeiro componente a falhar é a CPU da VM.** Com 5 vezes mais usuários
  (de 20 para 100), a vazão só passou de 38 para 48 requisições por segundo, e
  o p95 foi de 1,1 s para 7,4 s. Até as respostas 429, que saem antes de
  qualquer consulta ao banco, demoraram: a fila está no processamento da VM, e
  não na aplicação ou no banco. A E2.1.Micro só garante 1/8 de OCPU; com carga
  contínua, a Oracle retém a CPU (*steal*), e tudo na VM fica lento junto,
  inclusive o monitoramento.
- **O tempo piorou desde a Sprint 14:** o `k6-smoke.js`, com 10 usuários, teve
  p95 de 142 ms; hoje a carga baixa tem p95 de 1,2 s. Desde então a VM passou
  a rodar também o agente de observabilidade (~110 MiB), o OpenTelemetry na API
  e o Portainer, e a API passou a ficar atrás da Cloudflare. Com a memória
  mais apertada, o uso de swap e de CPU subiu.
- **A memória é um gargalo secundário:** a VM trabalha com swap o tempo todo,
  e a espera por disco (iowait) aparece sob carga.

## Sugestões de melhoria

1. **Trocar a VM por uma Ampere A1**, também do plano gratuito da Oracle (até
   4 OCPUs e 24 GB de RAM, sem CPU limitada por *steal*). É a mudança de maior
   efeito: tira o gargalo de CPU e o uso de swap. As imagens já são publicadas
   para arm64.
2. **Registrar menos linhas por requisição em produção** (por exemplo, só
   erros e escritas no log de acesso): cada linha passa pelo `docker-proxy`
   e pelo agente de observabilidade, que disputam a mesma CPU. *Feito em
   17/12/2026:* em produção, o log de acesso registra só erros e escritas
   (`LOG_ACESSO=essencial`, com `tudo` para voltar a registrar tudo).
3. **Guardar por alguns segundos as leituras repetidas** (perfil e lista de
   setores), que toda tela pede e quase nunca mudam.
4. **Contar o limite por IP em janela deslizante** em vez de janela fixa, para
   uma rajada que atravessa a virada não passar do teto por minuto.
5. **Medir o peso da observabilidade:** repetir o cenário `baixa` com o
   `docker-compose.observabilidade.yml` fora do `COMPOSE_FILE`, para saber
   quanto da piora desde a Sprint 14 vem do agente e dos traces.
6. **Repetir o teste depois da troca de VM**, incluindo o cenário com o limite
   aumentado, e revisar a meta de p95 com os números novos.
