# Bolha · decisões pendentes de privacidade, retenção e estornos

Revisão de 28/12. Material de decisão para Vitor. **Rascunho interno**, sem aprovação jurídica ou autorização de operação. A configuração de produção e seus índices não foram consultados nesta etapa.

## Matriz de decisão

| Assunto | Decisão existente e comportamento conhecido | Alternativas de baixo custo | Recomendação e aprovação pendente |
| --- | --- | --- | --- |
| Responsável e contato | Termos e Privacidade são rascunhos. Controlador, canal oficial e vigência ainda são marcadores. Não há atendimento automático completo de direitos. | Canal manual monitorado com registro restrito de pedidos; automação posterior se o volume justificar. | Definir responsável e canal verificável antes de publicar textos finais. Vitor valida identidade e operação; assessoria revisa textos e bases por finalidade. |
| Acesso e correção | Perfil permite editar informações disponíveis. Pedidos de acesso, exclusão e outros direitos exigem análise; não há promessa de exclusão automática. | Atendimento manual com verificação proporcional de identidade e registro mínimo; avaliar autosserviço depois. | Aprovar procedimento, responsáveis, prazos aplicáveis e exceções com revisão jurídica. Não solicitar senha ou código de acesso. |
| Expiração e descarte | A API bloqueia acesso normal à bolha expirada. A intenção é reter por 7 dias após a expiração, com exceções de moderação. O worker físico está bloqueado em produção no código; isso não garante exclusão em 7 dias. | Manter bloqueio e documentar retenção real enquanto se prepara operação; depois avaliar habilitação com plano de recuperação e monitoramento. | Não anunciar prazo garantido. Aprovar política de evidências, estatísticas mínimas, backups e operação antes de habilitar limpeza. |
| Índices antigos | Pode existir TTL legado em `bubbles` que apague antes do arquivamento, independentemente do worker. Estado real desconhecido. | Inventário somente leitura por operador autorizado; planejar manutenção se houver índice incompatível. | Solicitar inspeção futura separada. Não executar `syncIndexes`, remover índices ou migrar dados nesta etapa. |
| Mídia | Exclusão física depende de propriedade comprovada e ausência de referências. URLs públicas conhecidas, CDN e backups podem persistir. | Manter a entrega atual com essa limitação; avaliar entrega privada se revogação imediata for necessária. | Aprovar custo e necessidade antes de mudar arquitetura. Não prometer revogação imediata de URLs. |
| Compras e estornos | Compras estão pausadas na interface e novas operações são bloqueadas no modo enxuto. O código processa confirmações existentes; estorno/contestação de pagamento aprovado é registrado para análise, sem política completa de saldo consumido. | Manter pausado; se reativar, adotar atendimento manual documentado para contestações antes de automatizar. | Não habilitar cobrança agora. Decidir com revisão jurídica e do provedor como tratar crédito usado, prazo, contestação, comunicação e reconciliação idempotente. |
| Idade e fornecedores | Idade mínima e medidas de proteção ainda não foram definidas. Fornecedores e regiões precisam de confirmação. | Inventário manual de fornecedores e finalidades; revisão periódica. | Validar política etária, bases, transferências internacionais e salvaguardas com assessoria. Confirmar também registros legalmente exigíveis, separados dos logs de diagnóstico. |

## Antes de aprovar

1. Preencher controlador, contato oficial e data de vigência com informações confirmadas.
2. Definir atendimento de direitos e moderação, verificação de identidade e responsáveis.
3. Aprovar prazos por categoria, exceções, tratamento de backups e revisão dos índices legados.
4. Confirmar fornecedores, regiões, bases legais, idade e salvaguardas de transferência.
5. Definir política de estorno e contestação antes de reativar pagamentos.

Referências para revisão, sem parecer jurídico: [LGPD](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm), [direitos dos titulares — ANPD](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares), [Marco Civil](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm). Ver também [revisão de privacidade](../backend/docs/privacy-review.md), [retenção](../backend/docs/bubble-retention.md) e [auditoria](auditoria-tecnica-2026-12-28.md).
