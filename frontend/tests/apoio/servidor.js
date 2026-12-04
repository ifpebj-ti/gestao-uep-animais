// Servidor estático mínimo para os testes: serve a pasta src/ na porta 4173.
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..', 'src');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// Mesmas CSPs do Caddyfile (produção), para os testes rodarem com elas valendo:
// um onclick="...", <script> inline ou style="..." esquecido quebra o teste
// (ver fixtures.js). Só o connect-src muda: a API simulada fica em http://api.teste.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://cdngovbr-ds.estaleiro.serpro.gov.br https://fonts.googleapis.com",
  "font-src 'self' data: https://cdngovbr-ds.estaleiro.serpro.gov.br https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' http://api.teste",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

// google-login.html (iframe do botão do Google): o SDK do Google precisa de
// estilo inline, então a página tem uma CSP só dela, e só abre dentro do site.
const CSP_BOTAO_GOOGLE = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: https:",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "frame-src https://accounts.google.com/gsi/",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'"
].join('; ');

http.createServer(function (req, res) {
  var caminho = new URL(req.url, 'http://x').pathname;
  var arquivo = path.normalize(path.join(RAIZ, caminho === '/' ? 'index.html' : caminho));
  if (arquivo.indexOf(RAIZ) !== 0) { res.writeHead(403); return res.end(); } // bloqueia ../
  fs.readFile(arquivo, function (erro, dados) {
    if (erro) { res.writeHead(404); return res.end(); }
    var cabecalhos = { 'content-type': TIPOS[path.extname(arquivo)] || 'application/octet-stream' };
    if (path.basename(arquivo) === 'google-login.html') cabecalhos['content-security-policy'] = CSP_BOTAO_GOOGLE;
    else if (path.extname(arquivo) === '.html') cabecalhos['content-security-policy'] = CSP;
    res.writeHead(200, cabecalhos);
    res.end(dados);
  });
}).listen(4173);
