# Modo enxuto do Bolha

O modo enxuto é uma configuração reversível para a experiência pública. Ele mantém três páginas: **Início** (`/`), **Feed/Mapa** (`/feed`) e **Perfil** (`/profile` e `/profile/:username`). Criar uma bolha abre um painel sobre o Mapa; abrir uma bolha abre um painel de detalhe sobre a página de origem.

## Módulos ocultos e ações bloqueadas

Explorar, Em alta, Notificações, Mensagens, Loja, verificação e configurações continuam no código, com APIs e dados preservados. Seus endereços legados levam ao Mapa para quem está autenticado e ao Início para visitantes. O callback `/auth/google/success`, as rotas de autenticação e os webhooks técnicos continuam ativos. A moderação continua protegida por suas permissões e não aparece na navegação pública.

Enquanto o modo está enxuto, o servidor recusa a criação de conversas e o envio de novas DMs, bem como novas sessões de checkout da Loja e da verificação. A leitura autorizada de conversas existentes, denúncias, bloqueios, moderação, cancelamento/consulta de assinatura, recebimento de webhooks, expiração e processamento de operações já iniciadas continuam ativos.

## Reativação

O frontend usa `EXPERIENCE_MODE` em `frontend/src/config/experienceMode.js`.
No backend, `BOLHA_EXPERIENCE_MODE=full` só habilita o modo completo quando
`NODE_ENV=test`. Fora dos testes, a configuração atual mantém o modo enxuto.
Reativar módulos em produção exige uma decisão e mudança coordenada nos dois
serviços. As páginas e os dados existentes permanecem preservados.

## Rotas técnicas preservadas

O login por e-mail, cadastro e OAuth Google permanecem ativos. O retorno OAuth não é removido nem redirecionado antes da validação da sessão. Rotas de webhook e operações de manutenção do backend não são afetadas pelo modo de interface.
