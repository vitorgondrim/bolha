# Revisao tecnica do projeto Bolha

**Data:** 28/12/2026
**Escopo:** estado atual do checkout local, incluindo backend, frontend, configuracoes, documentacao e testes.

## Resumo executivo

A base tem uma separacao funcional entre React/Vite, API Express/Mongoose, Socket.IO e o contrato compartilhado de bolhas. Ha bons fundamentos: validacao compartilhada, testes de privacidade/autorizacao, protecao de origem para cookies, limites de upload, controle de sessao, redacao de logs e suporte a movimento reduzido em algumas telas.

Nao encontrei uma falha que impedisse os testes ou o build. Os pontos que merecem prioridade sao: fechar as decisoes de privacidade/retencao e pagamentos antes de lancar, tornar explicito o comportamento de rejeicoes assincronas no processo Node e preparar a sessao OAuth para reinicios ou multiplas instancias. O fluxo E2E existe, mas nao esta no pipeline de CI.

Este e um relatorio de revisao estatica e de verificacoes locais; nao e pentest, auditoria juridica, teste em dispositivos reais nem verificacao de producao.

## Contexto importante do checkout

O repositorio ja estava com muitas alteracoes locais, arquivos novos e algumas remocoes preparadas. Nenhuma alteracao funcional foi feita durante a revisao. As conclusoes descrevem o estado encontrado; antes de transformar recomendacoes em tarefas, confira o diff e confirme a intencao/autor dos arquivos ainda nao commitados.

## Achados prioritarios

### P1 — Rejeicoes assincronas podem ser registradas sem encerrar o processo

`bootstrap.js` e `server.js` registram, separadamente, listeners de `unhandledRejection`. Ambos apenas escrevem no log. Ao instalar um listener, o processo pode deixar de seguir o comportamento fatal padrao do Node e continuar operando depois de uma falha nao tratada, possivelmente com estado inconsistente. Os listeners duplicados tambem produzem diagnosticos redundantes.

**Recomendacao:** definir um unico tratamento global. Registrar erro sem dados sensiveis, parar de aceitar novas requisicoes, encerrar recursos e terminar com codigo diferente de zero em rejeicoes realmente nao tratadas. Erros esperados devem continuar tratados localmente e enviados ao middleware.

### P1 — Privacidade e termos ainda estao em rascunho

A tela legal contem placeholders para controlador, canal de privacidade e data de vigencia. A documentacao tambem deixa decisoes de retencao, idade, fornecedores, registros legais e direitos pendentes. O README registra que falta uma politica de estorno/contestacao antes de habilitar cobrancas reais.

**Recomendacao:** nao tratar os textos atuais como documentos aprovados. Fechar responsavel, contato, bases e prazos com assessoria juridica; definir politica de estorno/chargeback e fluxo de atendimento; so entao publicar os documentos e reativar cobrancas.

### P1 — Retencao fisica esta intencionalmente desativada em producao

O job de expurgo existe, mas o worker so o chama quando `BUBBLE_RETENTION_CLEANUP_ENABLED=true` em `development` ou `test`; a documentacao proibe sua ativacao em producao sem revisao/autorizacao. Assim, os sete dias documentados descrevem uma politica pretendida, nao uma garantia de exclusao fisica em producao. Alem disso, indices TTL legados no MongoDB podem apagar documentos independentemente do job e antes do arquivamento.

**Recomendacao:** antes de afirmar um prazo como garantia, definir e aprovar o fluxo operacional. Conferir os indices reais de `bubbles` em cada banco, com backup e plano de manutencao; nao usar `syncIndexes` nem remover indices sem procedimento aprovado. A documentacao de retencao ja explica esse risco e deve ser mantida alinhada ao comportamento implantado.

### P2 — Sessao OAuth usa o armazenamento em memoria padrao

O `express-session` nao recebe um `store`; portanto usa o `MemoryStore` padrao. O cookie dura 15 minutos e a sessao e usada para vincular o `state` do OAuth ao navegador. Reinicios durante o login podem invalidar o fluxo; com mais de uma instancia, o callback pode chegar a uma instancia sem a sessao original. O segredo da sessao tambem cai no `JWT_SECRET` quando `SESSION_SECRET` nao e configurado.

**Recomendacao:** configurar um segredo proprio e um armazenamento compartilhado com expiracao curta antes de escalar ou depender de OAuth resiliente. Validar o comportamento em deploy/restart.

### P2 — Inicializacao de diagnostico le variaveis antes do `.env`

`server.js` carrega `bootstrap.js` antes de chamar `dotenv.config`. O bootstrap imprime o estado das variaveis e valida as chaves antes de o `.env` local ser carregado; em desenvolvimento, esses diagnosticos podem afirmar incorretamente que variaveis nao estao configuradas. O bootstrap tambem substitui `process.exit` e intercepta `Module.prototype.require`, o que aumenta o acoplamento global do processo.

**Recomendacao:** carregar configuracao antes dos diagnosticos e validar variaveis em um modulo pequeno e previsivel. Remover instrumentacao global que nao tenha uma necessidade operacional comprovada; usar tratamento de processo, health checks e logs estruturados sem monkey-patching.

### P2 — A rota `/feed` esta declarada duas vezes

`App.jsx` declara `/feed` tanto no grupo de rotas publicas quanto novamente no grupo seguinte. A primeira definicao ja atende visitantes e usuarios autenticados; a segunda e redundante e pode confundir a manutencao e os testes de roteamento.

**Recomendacao:** manter uma unica declaracao publica e cobrir acesso anonimo/autenticado com um teste de roteamento.

### P2 — E2E nao faz parte do CI

O pipeline roda testes de integracao/unitarios do backend, lint, testes de utilitarios e build do frontend. O Playwright e iniciado por um script local separado e nao aparece como etapa do workflow. Isso deixa sem verificacao automatica os fluxos completos de cadastro, mapa, perfil, expiracao, midia e layout em viewport mobile.

**Recomendacao:** adicionar um smoke E2E pequeno e deterministico ao CI, usando banco isolado, credenciais simuladas e sem acesso a servicos/dados reais. Manter os cenarios longos ou visuais em uma etapa separada, se o custo justificar.

## Backend e operacao

- **Jobs e disponibilidade:** o Render esta configurado no plano `free`, enquanto vitalidade, expiracao de mensagens e limpeza sao executadas por timers/cron no processo. Confirmar que suspensao/reinicio do servico nao cria atrasos incompatíveis com a experiencia; expirar leituras por `expiresAt` e bom, mas tarefas de limpeza e notificacoes ainda dependem de worker ativo.
- **Deploy reproduzivel:** o manifesto usa `npm install`; preferir `npm ci` em deploy para instalar exatamente o lockfile.
- **Suporte de Node:** os pacotes aceitam Node `>=20.19 <27`, mas o CI testa apenas Node 20. Incluir pelo menos Node 22 na matriz e decidir se Node 26 e efetivamente suportado/certificado.
- **Limite JSON:** o parser global aceita 10 MB. Upload de imagem ja tem rota e limites proprios; revisar se algum endpoint JSON realmente precisa de 10 MB e reduzir o limite global, se nao.
- **Aplicacao e servidor:** `server.js` concentra middleware, CORS, sessoes, Socket.IO, rotas, conexao Mongo, jobs e shutdown. Separar configuracao da aplicacao, inicializacao do servidor e ciclo de vida dos workers melhoraria testes e manutencao sem exigir uma reescrita.
- **Persistencia e conformidade:** os logs de aplicacao evitam query strings, IPs e identificadores de conta, o que e positivo para minimizacao. A propria revisao de privacidade observa que esse log nao e um registro legal completo de acesso; definir separadamente se/quais registros legais sao exigidos e como retelos, com acesso restrito.
- **CORS/CSRF/auth:** a lista de origens e validação de origem para requisicoes com cookie, autenticacao de socket e protecao de salas sao boas bases. Manter testes cobrindo bypass por origem ausente, bearer tokens, sessoes revogadas e acesso a recursos de outros usuarios.

## Frontend, visual e mobile

- **Identidade:** o mapa de conversas e as bolhas concentricas dao uma identidade forte. A composicao por categorias, marcadores de vida e navegacao compacta diferenciam o produto.
- **Legibilidade:** varios textos auxiliares da navegacao mobile ficam em 8–9 px (`0.5–0.58rem`). Aumentar a tipografia minima ou remover hints de baixo valor e verificar contraste WCAG em estados normal, hover, disabled e erro.
- **Movimento:** algumas paginas respeitam `prefers-reduced-motion`, e o feed usa `useReducedMotion`; entretanto `foundation.css` define varias animacoes infinitas sem um fallback global. Centralizar a regra para animacoes decorativas e testar no iOS/Android reduz desconforto e trabalho de GPU.
- **Desempenho:** o build conclui e faz code splitting. O CSS global inicial tem 280 KB (49 KB gzip); o JS inicial, 275 KB (88 KB gzip); o chunk do feed, 142 KB (48 KB gzip). Medir em rede movel/dispositivo modesto, remover CSS realmente nao utilizado e adiar efeitos pesados. Nao vale remover estilos sem teste visual: ha varias folhas de refinamento que podem depender da ordem de importacao.
- **Qualidade mobile:** ha regras para safe areas, alvos de toque e layout em telas estreitas, alem de testes unitarios de posicionamento em viewport mobile. Completar com validacao visual em 320/360/390 px, tablet, teclado virtual, orientacao, safe area e Safari iOS/Chrome Android. Confirmar que o rodape fixo nunca cobre formularios, botoes ou mensagens de erro.
- **Acessibilidade:** preservar labels, foco visivel e navegacao por teclado ja existentes. Complementar com contraste automatizado/manual, leitor de tela, estados de carregamento/erro anunciados e mapa alternativo em lista para pessoas que nao conseguem navegar por objetos flutuantes.
- **Aviso de CSS:** o build passa, mas o PostCSS reporta sintaxe antiga em uma direcao de gradiente. Localizar a regra apontada durante o proximo ajuste de CSS e atualiza-la para evitar regressao quando o parser mudar.

## Estrutura, duplicacoes e candidatos a limpeza

### Candidatos de baixo risco para confirmar

- Remover a segunda declaracao de `/feed` descrita acima.
- `frontend/src/components/layout/AppLayout.jsx` e `frontend/src/layouts/PrivateLayout.jsx` nao aparecem referenciados no grafo de imports encontrado.
- `frontend/src/pages/Explore.jsx` nao e a pagina ligada a rota atual; `App.jsx` carrega `ExploreConstellation.jsx`. Confirmar se a tela antiga nao e mantida como alternativa antes de excluir.
- `backend/scripts/testBubbleHierarchy.js` e `testSoproAtomicity.js` sao scripts manuais fora do runner normal. Documentar quando usar, ligar a um comando de teste seguro ou arquivar depois de confirmar que nao sao ferramentas operacionais.

### Nao excluir automaticamente

- `backend/.dm-preview-memory.cjs` e `backend/.lean-preview-memory.cjs` estao como arquivos locais nao rastreados. Confirmar autoria e finalidade antes de incluir, mover ou excluir.
- `.cache`, logs, `dist`, relatorios Playwright e uploads sao artefatos locais. O ignore cobre esses tipos, mas o cache Mongo local pode conter dados de teste uteis: limpar somente apos confirmar que nao e necessario.
- Nao apagar paginas de mensagens, carteira, verificacao ou seus testes apenas porque o modo atual as pausa; ha gates de experiencia e endpoints que preservam partes desses fluxos.
- Nao remover dependencias apenas por parecerem redundantes: varias dependencias principais tem importacoes diretas no codigo.

### Simplificacao estrutural gradual

1. Definir uma fonte unica/explicita para o modo de experiencia; hoje frontend e backend tem gates separados. Incluir teste que garanta que a interface e a API concordam quando uma feature e pausada/reativada.
2. Dividir `server.js` por responsabilidade e tornar o bootstrap configuravel/testavel, sem mudar o contrato HTTP.
3. Quebrar componentes/telas maiores por fluxo e extrair estilos por componente em lotes pequenos, removendo regras antigas somente apos comparacao visual.
4. Declarar no README os comandos de lint, unit, integration e E2E com seus requisitos e distinguir testes locais de CI.

## Roteiro recomendado

1. **Antes do lancamento:** aprovar termos/privacidade, contato e politica de idade; definir estornos; decidir retencao real; auditar indices TTL no banco; definir armazenamento e segredo de sessao.
2. **Proxima rodada tecnica:** corrigir politica de `unhandledRejection`, remover rota duplicada, validar limites JSON, padronizar deploy com lockfile e adicionar smoke E2E no CI.
3. **Qualidade web/mobile:** validar telas em dispositivos e navegadores reais, contraste/tipografia, reduced-motion global, mapa alternativo acessivel e desempenho em rede movel.
4. **Limpeza:** confirmar imports e autoria dos arquivos candidatos, decidir destino dos scripts manuais/arquivos temporarios e fazer limpeza em PR separado com testes.

## Validacoes executadas

- Backend: `npm run test:run` — **46 arquivos, 266 testes passaram**.
- Frontend: `npm test` — **39 testes passaram**.
- Frontend: `npm run lint` — passou sem erros.
- Frontend: `npm run build` — passou; apresentou o aviso de sintaxe antiga de gradiente descrito acima.
- E2E Playwright e testes em dispositivos reais: **nao executados nesta revisao**.
