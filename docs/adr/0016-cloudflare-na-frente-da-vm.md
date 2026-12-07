# 0016. Cloudflare na frente da VM

- **Status:** Aceito
- **Data:** 2026-12-06
- **Complementa:** [0004](0004-deploy-vm-oracle-caddy.md)

## Contexto

O backend limita requisições por IP e o tamanho do corpo, mas tudo isso roda dentro da VM, que tem 1 GB de RAM e 2 CPUs. Um ataque volumétrico (DDoS) esgota a rede ou a CPU antes de chegar ao Express, e nada na frente do servidor segura esse tráfego (#303). O IP da VM esteve publicado no DNS desde o início, então quem quiser atacar já o conhece.

## Decisão

- **Domínio atrás da Cloudflare, no plano gratuito.** O DNS sai do Namecheap para a Cloudflare, e os registros `A` do site e da API ficam em modo proxy: quem acessa fala com a Cloudflare, que absorve o tráfego de ataque e repassa o resto para a VM.
- **HTTPS nas duas pontas, modo "Full (strict)".** A Cloudflare só repassa para a VM por HTTPS e confere o certificado da Let's Encrypt emitido pelo Caddy, que continua sendo renovado pelo desafio HTTP-01. "Always Use HTTPS" e HSTS ficam desligados na Cloudflare: o Caddy já redireciona e já envia o HSTS.
- **Firewall da VM só para a Cloudflare.** Na Security List da Oracle, as portas 80 e 443 aceitam só as faixas de IP publicadas pela Cloudflare. Quem conhece o IP da VM não consegue mais atacá-la direto. A porta 22 não muda.
- **IP real do usuário pelo Caddy.** As conexões chegam de IPs da Cloudflare. O Caddy confia nas faixas da Cloudflare (`trusted_proxies`) e lê o IP de quem acessa no `CF-Connecting-IP`; de qualquer outra origem vale o IP de quem conectou, então o cabeçalho não pode ser forjado. O Caddy repassa ao backend um `X-Forwarded-For` só com esse IP, e o backend continua com `TRUST_PROXY=1`. O limite de tentativas de login e a trilha de auditoria seguem usando o IP do usuário.
- **DNSSEC e CAA continuam,** agora configurados na Cloudflare (ver #305). A Cloudflare acrescenta ao CAA as autoridades que emitem os certificados dela, também para curinga, porque o certificado da borda cobre `*.uepanimais.me`.

## Implantação (07/12/2026)

- **Ordem seguida:** Caddy lendo o `CF-Connecting-IP` em produção; DNSSEC desligado no Namecheap e o DS fora do `.me` por mais de uma hora; nameservers trocados para `joyce` e `nick.ns.cloudflare.com`; DNSSEC religado pela Cloudflare, com o DS cadastrado no Namecheap (algoritmo 13, SHA-256); só então o firewall fechado.
- **Security List:** 15 regras de entrada TCP `80,443`, uma por faixa IPv4 da Cloudflare, com a descrição `Cloudflare`; as regras `0.0.0.0/0` das portas 80 e 443 foram removidas. A VM não tem IPv6 público, então as faixas IPv6 ficam só no `Caddyfile`.
- **Conferido:**
  - o domínio e a `api` resolvem para IPs da Cloudflare e respondem 200 com `server: cloudflare`;
  - a conexão direta ao IP da VM na porta 443 é recusada;
  - um login com senha errada aparece na trilha de auditoria com o IP de quem acessou;
  - o DNSSEC valida (`AD` no 8.8.8.8);
  - o certificado da borda é da Let's Encrypt e cobre o domínio e `*.uepanimais.me`.

## Alternativas consideradas

- **Proteção do provedor da VM:** a proteção de rede da Oracle não filtra ataques à aplicação, e o WAF dela exige um balanceador de carga na frente da VM, mais uma peça para a equipe manter.
- **Só limitar mais no Caddy ou no backend:** não ajuda contra ataque volumétrico, que esgota a VM antes de qualquer limite.
- **Certificado de origem da Cloudflare no lugar do Let's Encrypt:** só vale com a Cloudflare na frente. Se ela sair, o site fica com um certificado que os navegadores recusam.

## Consequências

- **Positivas:** um ataque volumétrico para na Cloudflare; o IP da VM deixa de responder na web; não há custo.
- **Negativas:** a Cloudflare abre o HTTPS para repassar o tráfego. Senhas e dados passam por ela descriptografados antes de seguir, criptografados de novo, para a VM. A lista de faixas da Cloudflare fica em dois lugares (Caddyfile e Security List) e precisa ser revisada se ela publicar faixas novas (cloudflare.com/ips-v4 e ips-v6).
- **Se a Cloudflare sair do ar ou a conta for perdida:**
  - Com o painel acessível: deixe os registros `A` em "DNS only" (nuvem cinza) e volte as portas 80 e 443 para `0.0.0.0/0` na Security List. O site volta a responder direto pela VM, com o mesmo certificado.
  - Sem o painel: troque os nameservers de volta para o Namecheap BasicDNS, recrie os registros `A` e CAA e reabra as portas. Desligue o DNSSEC antes, removendo o DS no Namecheap, para o domínio não ficar fora do ar.
  - O Caddy não precisa mudar: sem a Cloudflare, o IP de quem conecta já é o do usuário.
