FROM python:3.12-slim

# Atualiza pacotes do SO para corrigir vulnerabilidades criticas conhecidas
# antes de publicar a imagem.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY scripts/ ./scripts/

# Roda como um usuario sem privilegios, nao como root (#185): se o servico
# for comprometido, o invasor nao ganha root no container. Os arquivos acima
# continuam do root e so precisam ser lidos.
RUN useradd --system --no-create-home --shell /usr/sbin/nologin app
USER app

EXPOSE 5000

CMD ["python", "scripts/app.py"]
