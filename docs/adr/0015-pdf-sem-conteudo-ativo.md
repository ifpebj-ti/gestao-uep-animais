# 0015. PDFs com conteúdo ativo recusados no envio

- **Status:** Aceito
- **Data:** 2026-12-05
- **Complementa:** [0002](0002-postgresql.md)

## Contexto

O envio de documentos aceita só PDF de verdade (assinatura `%PDF-`, leitura pelo `pdf-lib`), até 10 MB. Mas um PDF pode levar código que roda ao ser aberto: JavaScript, ações automáticas, abertura de programas, arquivos anexados. O arquivo fica no banco e é baixado por outras pessoas, então o sistema poderia distribuir um PDF malicioso (#306).

A ideia inicial era verificar cada PDF com o ClamAV. A VM de produção tem 956 MiB de RAM e já usa swap; só o ClamAV precisa de mais de 1 GB para carregar as assinaturas.

## Decisão

- **Recusar PDF com conteúdo ativo no envio.** Ao validar o PDF, o backend procura estes nomes: `JavaScript`, `JS`, `OpenAction`, `AA`, `Launch`, `EmbeddedFile(s)`, `RichMedia`, `XFA`, `ImportData` e `SubmitForm`. Achando algum, responde 400, com o que encontrou, e não grava o arquivo.
- **Duas buscas:**
  - nos objetos interpretados pelo `pdf-lib`, inclusive os compactados em object streams;
  - no texto cru do arquivo, com os nomes decodificados (`/J#61vaScript` é `/JavaScript`), para pegar o que o `pdf-lib` não interpretou.
- **Auditoria:** cada recusa vira o evento `documentos.conteudo_ativo_recusado` na trilha, com quem enviou, o nome do arquivo e o que foi encontrado. A trilha de escritas não grava respostas 400, por isso o registro é explícito.
- **Links comuns continuam aceitos:** ações `URI` (abrir um site) não estão na lista.
- **Só no envio:** a união de PDFs trabalha com documentos que já passaram por essa verificação.

## Alternativas consideradas

- **ClamAV num contêiner:** não cabe na memória da VM atual. Fica para quando o deploy for para uma VM maior (Ampere A1 do plano gratuito da Oracle, com até 24 GB; as imagens já são publicadas para `arm64`).
- **Serviço externo de varredura (VirusTotal e semelhantes):** os PDFs têm dados do setor e de pessoas, e ficariam disponíveis para terceiros.
- **Reescrever o PDF sem o conteúdo ativo, em vez de recusar:** muda o documento enviado sem a pessoa saber, e é fácil deixar passar uma variação.

## Consequências

- **Positivas:** fecha o caminho que um PDF usa para executar alguma coisa ao ser aberto, sem infraestrutura nova e sem custo de memória relevante.
- **Negativas:** um PDF legítimo com formulário interativo ou anexo é recusado. A mensagem orienta a gerar o PDF de novo, por exemplo com "Imprimir como PDF".
- **Riscos aceitos:** não é um antivírus. Um arquivo com malware que não depende de conteúdo ativo (por exemplo, explorando uma falha do leitor de PDF na renderização) não é detectado.
