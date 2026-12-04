/* Botão "Continuar com o Google" (Google Identity Services), isolado nesta
   página que roda num iframe da tela de login. Ver google-login.html.

   Usamos o BOTÃO NATIVO do Google (renderButton), e não um botão nosso
   chamando prompt(): o prompt() só aparece quando já existe uma sessão do
   Google aberta no navegador (em aba anônima ele simplesmente não aparece).
   O botão nativo abre o seletor de conta numa janela de verdade.

   O credential (ID token) vai para a página principal por postMessage, só
   para a mesma origem; quem chama POST /api/auth/google é ela. */
(function () {
  'use strict';

  var ORIGEM = window.location.origin;
  var avisou = false;

  function avisarPagina(mensagem) {
    if (window.parent === window) return; // aberta fora do iframe: não há a quem avisar
    mensagem.origem = 'sisgep-google';
    window.parent.postMessage(mensagem, ORIGEM);
  }

  function indisponivel() {
    if (avisou) return;
    avisou = true;
    avisarPagina({ tipo: 'indisponivel' });
  }

  function desenharBotao() {
    var clientId = window.__APP_CONFIG__ && window.__APP_CONFIG__.GOOGLE_CLIENT_ID;
    if (!clientId || !window.google || !window.google.accounts || !window.google.accounts.id) {
      indisponivel();
      return;
    }
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: function (resposta) {
        avisarPagina({ tipo: 'credencial', credential: resposta.credential });
      }
    });
    window.google.accounts.id.renderButton(document.getElementById('botaoGoogle'), {
      type: 'standard',
      theme: 'outline',
      shape: 'pill',
      size: 'large',
      text: 'continue_with',
      logo_alignment: 'left',
      locale: 'pt-BR',
      width: 320
    });
  }

  // ambiente sem GOOGLE_CLIENT_ID (ver frontend/.env.example): nem carrega o SDK
  if (!(window.__APP_CONFIG__ && window.__APP_CONFIG__.GOOGLE_CLIENT_ID)) {
    indisponivel();
    return;
  }

  var script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.addEventListener('load', desenharBotao);
  // rede bloqueando accounts.google.com, bloqueador de anúncios etc.
  script.addEventListener('error', indisponivel);
  document.head.appendChild(script);
})();
