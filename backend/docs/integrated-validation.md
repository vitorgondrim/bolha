# Validação integrada local

## Ambiente

O comando E2E cria um MongoDB temporário, usa um identificador de instância para proteger a limpeza das fixtures e inicia API e Vite nas portas 5290 e 5291. Não usa o `.env` do projeto. O servidor de testes usa entrega de e-mail e armazenamento de mídia simulados. O navegador de testes só pode acessar os endereços locais; URLs de mídia fictícias são interceptadas quando necessário.

No Windows, com as dependências já instaladas e o binário local do MongoDB disponível:

```powershell
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false'
$env:MONGOMS_SYSTEM_BINARY = (Resolve-Path 'backend/node_modules/.cache/mongodb-memory-server/mongod-x64-win32-7.0.24.exe').Path
Set-Location backend
npm.cmd test
Set-Location ../frontend
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd run test:e2e
```

O Edge deve estar instalado. Se as portas estiverem ocupadas, escolha outras com `BOLHA_E2E_API_PORT` e `BOLHA_E2E_WEB_PORT`. Não interrompa processos de outra pessoa. O executor encerra apenas os processos que iniciou. A suíte usa dados sintéticos e as fixtures de relógio só operam no banco temporário identificado pelo executor.

## Cobertura e limites

- O navegador percorre cadastro, confirmação simulada, acesso ao mapa, criação e mídia, busca, perfil, navegação, interações e retorno. Os testes de API cobrem código inválido/expirado, reenvio, recuperação, revogação, Google simulado e colisão de contas.
- Os testes de retenção usam tempo controlado e provedor simulado para exercitar expiração, prazo de sete dias, denúncias, referências de mídia, falhas, repetição e estatísticas. O teste de navegador também aguarda uma expiração curta real.
- A emulação de largura e toque não substitui Android/iPhone físicos. Google real, entrega Brevo, CDN, Cloudinary real e comportamento no Render não são validados por esta suíte.

## Rodada local de 28/12/2026

- API Vitest com MongoDB temporário: 46 arquivos, 266 testes aprovados.
- Frontend: 39 testes aprovados, lint e build concluídos. O build emitiu um aviso de sintaxe antiga de gradiente CSS.
- Edge: 34 cenários E2E aprovados. A jornada integrada também conferiu decodificação PNG/JPEG e dois quadros do GIF sintético.
- Foi corrigido um deslocamento do botão de confirmação no mobile ao retirar o foco do campo. O teste de navegação entre comentários também passou a trazer a resposta para a área visível antes de apontar para ela.

Antes de publicar, repetir as suítes na revisão escolhida, revisar pendências de privacidade e retenção e planejar a validação autorizada de provedores e aparelhos físicos. Nenhuma dessas verificações de produção é substituída pelos testes locais.

## Smoke do CI

O workflow instala as dependências com `npm ci` e instala o Chromium associado ao Playwright do lockfile com `npx playwright install --with-deps chromium`. Depois executa `npm run test:smoke` no frontend. A jornada reutiliza `core.spec.cjs`: acesso ao Mapa, cadastro e confirmação simulada, criação, perfil, login, sessão e navegação mobile. Não executa a suíte visual longa.

O executor inicia um MongoDB temporário próprio, API e Vite em portas locais. E-mail e mídia são simulados; não são necessários segredos. No CI Linux, o binário MongoDB 7.0.24 é obtido pelo mongodb-memory-server, usando `MONGOMS_DISTRO=ubuntu-22.04`. Os processos são encerrados ao final, inclusive em falhas. A etapa é parte do job de testes existente e não altera a configuração do deploy.

Para reproduzir com Chromium instalado, na pasta frontend:

```powershell
npx playwright install chromium
$env:BOLHA_E2E_BROWSER = 'chromium'
npm.cmd run test:smoke
```

Sem a variável, o padrão local continua sendo Edge. Para evitar downloads do MongoDB no Windows, configure `MONGOMS_SYSTEM_BINARY` e `MONGOMS_RUNTIME_DOWNLOAD=false` conforme o exemplo acima. Linux requer as bibliotecas do Chromium e acesso ao binário de teste. O smoke não valida Google real, entrega de e-mail, Cloudinary, pagamentos ou aparelhos físicos.

## Validação futura de mídia real e TTL

Esta rodada não executa o ensaio real. Com autorização específica, o procedimento opt-in em `backend/scripts/verifyRealMedia.cjs` exige MongoDB temporário e usa somente ativos sintéticos registrados pelo próprio ensaio. Antes de executar, revisar o script e seu escopo de limpeza, confirmar autorização, credenciais e possíveis custos. Verificar a existência/ausência dos IDs do ensaio pela API do provedor; cache de CDN não comprova a presença do original.

O índice TTL legado deve ser inspecionado por operador autorizado com `db.bubbles.getIndexes()` no banco correto. A retirada de um índice incompatível exige plano e aprovação próprios. Não executar `syncIndexes`, limpeza física ou migração em produção como parte desta validação. Consulte [ciclo de vida](bubble-retention.md).
