# Propriedade de imagens

Uploads de avatar, capa e publicação recebem um identificador aleatório gerado pelo servidor. O servidor registra em `MediaAsset` o dono autenticado, a conta do Cloudinary, os identificadores retornados pelo provedor, o tipo e cada vínculo com um documento. URLs externas continuam disponíveis para exibição quando aceitas pelo fluxo existente, sem autorização de exclusão no provedor. URLs do Cloudinary sem registro confiável não podem ser associadas a novos documentos.

Cada vínculo recebe um token próprio. A substituição só libera o vínculo anterior depois de salvar a nova referência. A exclusão física exige ausência de vínculos e usa o identificador de ativo registrado na conta original. Referências legadas encontradas por URL impedem a exclusão. Falhas confirmadas de exclusão ficam pendentes para nova tentativa; não há varredura retroativa para apagar mídia antiga.

Em falhas de gravação com resultado incerto, o sistema prefere reter um arquivo ou vínculo a apagar um ativo ainda em uso. Documentos removidos por rotinas antigas ou por expiração automática também podem deixar vínculos órfãos. A reconciliação desses casos exige revisão específica e não é executada automaticamente.

Antes de publicar, confirme que a conta configurada no servidor permite consultar/excluir ativos por `asset_id` na API de administração do Cloudinary. A conta deve permanecer a mesma usada no upload. O fluxo aceita a resposta padrão HTTPS de `res.cloudinary.com`; domínios personalizados exigem adaptação explícita. As imagens legadas permanecem visíveis e não são excluídas fisicamente sem um vínculo confiável. Uma eventual migração deve conferir os ativos e referências no provedor e no banco, com revisão e backup próprios. Nenhum script de migração foi executado.

Os testes usam um provedor falso e MongoDB temporário. O teste de navegador é executado em `frontend` com `npm run test:e2e -- media-ownership.spec.cjs`.
