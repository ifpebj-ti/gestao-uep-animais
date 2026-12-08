FROM nginx:1.29-alpine

# Atualiza pacotes do SO para corrigir vulnerabilidades criticas conhecidas
# (ex.: CVE do openssl/libcrypto/libssl) antes de publicar a imagem.
RUN apk update && apk upgrade --no-cache

COPY src/ /usr/share/nginx/html/

# Oculta a versão do nginx e deixa os redirecionamentos relativos (ver nginx-security.conf)
COPY nginx-security.conf /etc/nginx/conf.d/00-server-tokens.conf

# HTML, CSS e JS sempre conferidos com o servidor (ver nginx-cache.conf)
COPY nginx-cache.conf /etc/nginx/conf.d/01-cache.conf

# Script que gera js/config.js a partir de js/config.js.template na
# inicializacao do container, substituindo API_URL pelo valor real
# (ver docker-entrypoint.d/40-generate-api-config.sh).
COPY docker-entrypoint.d/40-generate-api-config.sh /docker-entrypoint.d/40-generate-api-config.sh
RUN chmod +x /docker-entrypoint.d/40-generate-api-config.sh

# Roda como o usuario "nginx" (ja existe na imagem oficial), nao como root
# (#185): se o nginx for comprometido, o invasor nao ganha root no container.
# Sem root, o nginx precisa gravar o PID em /tmp, os temporarios em
# /var/cache/nginx e, na subida, o js/config.js (so esse arquivo, o resto do
# site continua so leitura). A porta 80 continua: o Docker (20.10+) libera
# portas baixas para usuario comum dentro do container.
RUN sed -i -e 's,^pid .*,pid /tmp/nginx.pid;,' -e '/^user /d' /etc/nginx/nginx.conf \
 && touch /usr/share/nginx/html/js/config.js \
 && chown nginx:nginx /usr/share/nginx/html/js/config.js \
 && chown -R nginx:nginx /var/cache/nginx
USER nginx

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
