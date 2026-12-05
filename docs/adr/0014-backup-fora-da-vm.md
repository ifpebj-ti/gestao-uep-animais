# 0014. Backup criptografado fora da VM

- **Status:** Aceito
- **Data:** 2026-12-05
- **Complementa:** [0004](0004-deploy-vm-oracle-caddy.md)

## Contexto

O `scripts/backup-db.sh` faz um dump diário do banco e o guarda em `~/backups`, na mesma VM do banco. Se a VM se perder (falha do provedor, exclusão por engano, invasão, ransomware), o banco e os backups somem juntos (#302). O dump tem dados pessoais (nomes, e-mails, hashes de senha) e os PDFs enviados ao sistema, então uma cópia fora da VM não pode sair em texto aberto.

## Decisão

- **Destino:** um bucket do Object Storage da Oracle, na mesma conta e região da VM, dentro da cota gratuita.
- **Criptografia:** cada backup é criptografado na VM com o [age](https://age-encryption.org), com a chave pública. A chave privada fica com a equipe, fora da VM: quem invadir a VM não abre os backups enviados.
- **Acesso da VM:** sem chave guardada. A VM se identifica pela própria instância (*instance principal*, via dynamic group), e a policy só permite criar e listar arquivos nesse bucket; ler, sobrescrever e apagar são negados.
- **Retenção:** uma regra de retenção travada (*locked*) impede apagar qualquer arquivo antes de 30 dias, inclusive pela conta da Oracle. Uma regra de ciclo de vida apaga os arquivos com 35 dias.
- **Envio:** o `backup-db.sh` chama o `scripts/enviar-backup.sh` depois de gravar o backup local. Uma falha no envio vai para o `backup.log` como `ERRO`, e o backup local fica.
- **Configuração:** `BACKUP_REMOTO` no `.env` (remoto do `rclone` + bucket). Vazio, o envio fica desligado.

## Alternativas consideradas

- **Baixar os backups para um computador da equipe:** não depende de nuvem, mas só funciona com a máquina ligada e espalha dados pessoais em computadores pessoais.
- **Backblaze B2 ou outro provedor externo:** exigiria conta, cartão e chave de acesso guardada na VM. A Oracle já hospeda a VM e dispensa a chave.
- **Snapshot do volume de boot da VM:** copia o disco inteiro, inclusive o `.env`, sem criptografia própria, e fica na mesma conta, sem retenção travada.

## Consequências

- **Positivas:** perder ou comprometer a VM não leva os backups. Mesmo com a VM invadida, os arquivos enviados não podem ser lidos nem apagados.
- **Negativas:** sem a chave privada, nenhum backup enviado pode ser aberto. A equipe precisa guardar essa chave em dois lugares seguros.
- **Riscos aceitos:** o bucket fica na mesma conta da Oracle que a VM. A retenção travada impede apagar os arquivos dentro do prazo, mas encerrar a conta inteira levaria tudo. O `.env` não entra no backup e deve ser guardado à parte, num gerenciador de senhas.
