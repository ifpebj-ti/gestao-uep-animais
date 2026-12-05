# Fontes

Servidas pelo próprio site no lugar dos CDNs (issue #284). Declaradas em
`css/fonts.css`.

| Arquivo | Fonte | Origem |
|---|---|---|
| `rawline-400.woff2`, `rawline-400i.woff2`, `rawline-600.woff2`, `rawline-700.woff2`, `rawline-800.woff2` | Rawline (pesos 400, 400 itálico, 600, 700 e 800) | Design System do gov.br: `https://cdngovbr-ds.estaleiro.serpro.gov.br/design-system/fonts/rawline/font/` |
| `open-sans-latin.woff2` | Open Sans variável, recorte latino (400 a 800) | Google Fonts (`fonts.gstatic.com`, Open Sans v44) |

As duas são distribuídas sob a SIL Open Font License 1.1 (texto em
`OFL.txt`). A Rawline deriva da Raleway, de Matt McInerney, Pablo Impallari
e Rodrigo Fuenzalida; a Open Sans é dos autores do projeto Open Sans
(https://github.com/googlefonts/opensans).

Para acrescentar um peso, baixe o `.woff2` da mesma origem e declare um
`@font-face` novo em `css/fonts.css`.
