# Ciclo de vida e retenção

`expiresAt` é o prazo de acesso. As leituras e interações normais exigem uma bolha viva; comentários pertencem à bolha. O monitor registra a morte e processa a herança, mas uma bolha não depende dele para ficar inacessível. A morte natural conserva o prazo original mesmo após uma suspensão do servidor. Uma filha já expirada não pode ser promovida.

## Limpeza física

O job `expireBubbleContent` considera elegíveis as bolhas cujo `expiresAt` ocorreu há pelo menos sete dias. Denúncias pendentes/em análise preservam a evidência. A reserva no documento coordena denúncias, reaberturas e exclusão. O job arquiva contagens e identificadores mínimos antes de excluir o documento, neutraliza notificações e remove texto de denúncias encerradas. A limpeza de mídia usa apenas o vínculo registrado e o serviço de propriedade; referências compartilhadas e URLs legadas não comprovadas não são destruídas.

A rotina é repetível. Falhas de mídia ficam pendentes no registro do ativo e podem ser tentadas novamente. Uma reserva interrompida de moderação pode exigir revisão operacional antes da limpeza, pois a opção conservadora é preservar a evidência. O worker existente pode retomar lotes ao acordar. Não há garantia de exclusão exatamente no sétimo dia se o serviço estiver dormindo, houver fila ou falhas. Não há serviço pago adicional.

O agendamento físico está **desativado por padrão** e bloqueado em `NODE_ENV=production`. Em ambiente local de desenvolvimento/teste **isolado**, `BUBBLE_RETENTION_CLEANUP_ENABLED=true` permite exercitar o worker existente. Os testes também chamam o job diretamente em MongoDB temporário, com o provedor de mídia simulado. Não habilitar em produção sem revisão e autorização próprias.

## Índices antigos

Versões antigas podem ter criado um TTL em `updatedAt` com filtro `oxygenLevel: 0`. Retirar a declaração do esquema não remove o índice existente. Um TTL pode apagar documentos antes do arquivamento, independentemente da configuração do job. Em uma manutenção autorizada, um operador deve consultar `db.bubbles.getIndexes()` no banco correto, conferir nome, chave, `expireAfterSeconds` e filtro parcial. Se houver TTL incompatível, planejar janela, recuperação e remoção **somente do índice identificado**, com aprovação separada. Não usar `syncIndexes`, não remover índices automaticamente e não executar esta migração nos testes locais.

## Mídia e limites

O bloqueio da API não revoga uma URL pública do Cloudinary já conhecida. Durante a retenção, a URL pode continuar funcionando diretamente. Mesmo após excluir a origem, caches/CDN e cópias podem persistir. Garantia de revogação imediata exigiria entrega privada com autorização por acesso e uma revisão de arquitetura, custo e invalidação de cache. Mídia compartilhada ou legada sem prova de propriedade exige reconciliação separada. Backups não são apagados imediatamente e estatísticas anteriores à coleta não podem ser reconstruídas com segurança.
