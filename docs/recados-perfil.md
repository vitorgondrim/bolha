# Recados no perfil

Implementação local para avaliação. O acesso normal fica no perfil da pessoa, pela bolha Recados. Retribuir abre o mural do remetente com uma nova composição. Não há entrada de Recados no HUD.

## Visibilidade e ações

- O envio é reservado por padrão. O servidor identifica remetente e destinatário pela sessão e pelo perfil escolhido. Recados públicos aparecem no mural; reservados aparecem somente para os participantes. Bloqueios impedem o contato e ocultam os recados entre as contas.
- Um recado reservado só se torna público depois de uma solicitação de um participante e do consentimento do outro. A solicitação inclui a concordância de quem a iniciou. Não há conversa encadeada nem contagem de recados privados para terceiros.
- O remetente pode excluir o envio. O destinatário pode removê-lo do mural; o remetente ainda pode localizar e excluir o próprio envio. Recados não seguem a expiração nem os contadores do Mapa.
- Denúncias guardam evidência para revisão restrita. A abertura da evidência exige papel de moderador ou administrador **e** a permissão específica `recadosModerationAllowed`, além de motivo registrado na trilha de auditoria. O papel sozinho não concede acesso. A atribuição dessa permissão exige procedimento administrativo controlado, ainda a definir antes de uso real.
- Envio e denúncia têm limites separados. Não são enviados eventos de recado por socket. Os dados de mensagens antigas são preservados; os caminhos HTTP de DM ficam indisponíveis e a navegação antiga retorna ao Mapa. Modelos e código legado permanecem para compatibilidade e revisão.

## Revisão e limites

Não há criptografia ponta a ponta. O serviço armazena o conteúdo e a equipe especificamente autorizada pode acessar evidências denunciadas para moderação. Antes de disponibilizar a função, revisar a atribuição e revogação de permissões, acesso à trilha, retenção das evidências e os textos legais com responsáveis pelo produto. Termos e Privacidade permanecem rascunhos. Não há migração de DMs para Recados.

## Verificação local

Em `frontend`, execute `npm run test:e2e -- profile-notes.spec.cjs` com o MongoDB temporário configurado pelo runner de testes do projeto. A suíte usa contas sintéticas e não precisa de serviços externos. Para conferir pela interface, abra um perfil no HUD e selecione Recados. Use duas sessões locais distintas para verificar o consentimento e a visibilidade.
