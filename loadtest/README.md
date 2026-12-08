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

1. **Com o limite padrão da API** (600 requisições por IP por minuto): rodar
   `baixa` e `media`. O `media` passa do limite, e as respostas 429 mostram a
   proteção funcionando.
2. **Com o limite aumentado**, para medir a capacidade real. Na VM, na pasta do
   projeto, acrescentar `LIMITE_GLOBAL_MAXIMO=100000` ao `.env` e rodar
   `docker compose up -d backend`. Rodar `media` e `alta` de novo, com o painel
   do Grafana aberto (`grafana/painel-sisgep.json`) e, na VM,
   `docker stats` para acompanhar CPU e memória.
3. **Voltar o limite:** tirar a linha do `.env` e rodar
   `docker compose up -d backend`. Conferir com
   `docker compose exec backend printenv LIMITE_GLOBAL_MAXIMO` (deve mostrar 600).

O teste sai pela Cloudflare como um usuário comum. Se ela começar a responder
com desafio (status 403), pare e anote: é a proteção contra DDoS agindo.

## Resultados

_(preencher após a execução)_

## Gargalos e componente que falha primeiro

_(preencher após a execução)_

## Sugestões de melhoria

_(preencher após a execução)_
