# 0018. Portainer para gerenciar os contêineres

- **Status:** Aceito
- **Data:** 2026-12-07

## Contexto

A #248 pede uma interface web para consultar o estado e os logs dos contêineres da VM e reiniciar serviços sem depender só do SSH. A VM tem 956 MiB de RAM, já com a aplicação e o agente de observabilidade (ADR 0017). A interface tem de ser acessível só por HTTPS, com autenticação, sem abrir portas além de 80 e 443 (o firewall da Oracle só aceita a Cloudflare nelas; ADR 0016).

## Decisão

- **Portainer CE** (`docker-compose.gerenciamento.yml`), com limite de 128 MB de memória. Lista os contêineres de todos os arquivos do compose, com estado, logs, consumo e os botões de reiniciar, parar e iniciar.
- **Acesso só pelo Caddy**, em `https://painel.<domínio>`, atrás da Cloudflare como o resto do site. O Portainer não publica porta: o Caddy fala com ele pela rede interna do compose.
- **Administrador criado na subida**, com a senha de um arquivo que fica só na VM (`portainer-admin.txt`, fora do Git). O Portainer, sem isso, espera alguém abrir a página e criar o primeiro administrador; com a página pública, qualquer pessoa poderia fazer isso antes da equipe.
- **Opcional:** só sobe com o arquivo no `COMPOSE_FILE` do `.env`. Sem ele, a produção roda como antes e `painel.<domínio>` responde 502.

## Alternativas consideradas

- **Dockge:** gerencia bem arquivos de compose, mas trabalha com pastas de stacks próprias, não com o `COMPOSE_FILE` em uso na VM, e usa mais memória (Node.js).
- **Portainer só por túnel SSH** (porta em `127.0.0.1`): mais fechado, mas a #248 pede acesso web sem depender do SSH, e a banca precisaria de chave na VM para ver a plataforma.
- **Senha extra no Caddy (`basic_auth`) na frente do Portainer:** a interface do Portainer manda o próprio token no cabeçalho `Authorization`, o mesmo do `basic_auth`, e as duas autenticações não convivem.

## Consequências

- **Positivas:** a equipe vê estado, logs e consumo e reinicia serviços pelo navegador; a demonstração da infraestrutura não depende de terminal.
- **Negativas:**
  - o Portainer precisa do `docker.sock` com escrita para reiniciar contêineres: quem entrar nele controla o Docker e, na prática, a VM. A proteção é a senha do administrador: longa e aleatória, guardada no gerenciador de senhas, nunca compartilhada fora da equipe;
  - mais uma página de login pública. Uma camada a mais, se necessário, é o Cloudflare Access (gratuito) na frente de `painel.<domínio>`, liberando só os e-mails da equipe;
  - a versão da imagem é fixa e precisa ser atualizada à mão (o Dependabot do repositório só acompanha as imagens dos Dockerfiles).
- **Desligar:** tirar o arquivo do `COMPOSE_FILE` e rodar `docker compose up -d --remove-orphans`.
