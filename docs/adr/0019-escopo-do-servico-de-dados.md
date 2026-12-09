# 0019. Escopo do serviço de dados: só saúde, com cobertura que diz o que mede

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto

O ADR 0003 criou o serviço `data`, em Python/Flask, para relatórios e processamento de dados. Na Sprint 13 os relatórios foram feitos no backend, e o serviço ficou só com `GET /health`. O 0003 deixou a revisão pendente: dar ao serviço uma função real ou retirá-lo.

A auditoria cruzada de 24/11 (achados P06 e M17, issue #168) apontou o efeito colateral: o CI exigia cobertura mínima de 70% no serviço, e ela era cumprida por um único teste da rota `/health`. Lida como métrica de qualidade, a cobertura passava a impressão de que havia regras de negócio testadas ali, e não havia.

Em 08/12 o serviço tem 9 instruções: a rota `/health` e a subida do servidor na porta de `DATA_SERVICE_PORT`. Os 3 testes de `data/test/test_app.py` cobrem as duas, com 100%. O CI passou a exigir 90% (#246), e a #246 pede um gate de cobertura também para este serviço.

## Decisão

- **O serviço `data` continua na arquitetura e no deploy, com escopo só de saúde.** Ele responde `GET /health`, usado pelo healthcheck do Docker Compose, e não tem regra de negócio. Os relatórios, o controle de acesso e as agregações continuam no backend (ADR 0003, Sprint 13).
- **O gate de cobertura fica, com o significado dito por escrito.** Os 90% protegem o código que existe (a rota de saúde e a subida do servidor), e não medem regra de negócio. O nome do passo no CI e o README dizem isso, e a Matriz de Rastreabilidade registra o escopo. Com isso, a métrica deixa de ser enganosa sem deixar de pegar regressões.
- **Regra para qualquer rota nova.** Ela entra no mesmo PR que os testes de três cenários: sucesso, erro de entrada e banco indisponível. Será chamada só pelo backend, pela rede interna do Compose, sem porta publicada em produção. O backend continua sendo quem confere perfil e UEP antes de chamar o serviço.
- **Quando retirar.** Se o serviço continuar sem rota de negócio na próxima revisão da arquitetura, ou se a VM precisar da memória dele, ele sai do `docker-compose.prod.yml`, do CD e do CI. Isso se faz num ADR novo que substitui este.

## Alternativas consideradas

- **Retirar o serviço agora:** é a opção mais enxuta, mas mexe no deploy, no CD (imagens, SBOM e attestation) e no CI na véspera da entrega de 09/12, e tira a parte em Python da arquitetura descrita no Documento de Visão. O ganho é só um contêiner a menos, pequeno e já sem porta exposta.
- **Criar agora uma rota de negócio,** como projeção de consumo de ração: duplicaria cálculos que já estão no backend (cobertos pelos testes `comprasAlgoritmo` e `estoqueAlertas`), com o controle de acesso em dois lugares. Fazer isso só para justificar o serviço iria contra o motivo da revisão da Sprint 13.
- **Tirar o gate de cobertura do serviço:** era a sugestão da issue para o caso de o serviço ficar só com `/health`. Não foi seguida porque a #246 exige o gate e, sem ele, uma rota nova poderia entrar sem nenhum teste. Mantido com o escopo declarado, o gate não engana e ainda protege.

## Consequências

- **Positivas:**
  - fica escrito o que o serviço faz e o que a cobertura dele mede;
  - qualquer função nova já tem a regra de testes e de rede definida;
  - nada muda no deploy às vésperas da entrega.
- **Negativas:**
  - continua um contêiner sem função de negócio na VM de 1 GB, com imagem publicada e varrida pelo Trivy a cada merge;
  - os 100% de cobertura do serviço não dizem nada sobre a qualidade do sistema, e é preciso lembrar disso ao comparar números (Matriz de Rastreabilidade, seção 1).
