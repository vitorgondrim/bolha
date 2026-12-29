# Sessões OAuth

O cookie assinado `bolha.sid` identifica uma sessão curta no MongoDB existente. A coleção `oauth_sessions` expira após 15 minutos de inatividade. `oauth_states` guarda apenas o hash do state por sessão, por até 10 minutos. O callback consome o registro atomicamente antes de trocar o código com o Google. A expiração é verificada na consulta mesmo antes de o TTL apagar o documento.

Todas as instâncias precisam usar o mesmo MongoDB e o mesmo `SESSION_SECRET`. Em produção, configure um segredo dedicado de pelo menos 32 caracteres, diferente de `JWT_SECRET`. A inicialização falha se ele estiver ausente ou inválido. Não copie segredos para documentação ou logs. Em desenvolvimento, o segredo JWT pode ser usado como fallback.

O usuário de banco precisa de leitura, escrita e criação dos índices TTL nessas duas coleções. O armazenamento usa o driver já disponível pelo Mongoose, sem serviço ou pacote adicional. Uma troca de segredo invalida cookies OAuth em andamento; o usuário pode iniciar o login novamente. Se o MongoDB estiver indisponível, o fluxo deve falhar fechado.
