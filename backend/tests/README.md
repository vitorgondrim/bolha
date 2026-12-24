# Testes locais isolados

Na pasta `backend`, execute `npm run test:run`. A suíte inicia instâncias temporárias do MongoDB com banco `bolha_test`. Não carrega o `.env` do projeto e não usa `MONGO_TEST_URI`. Os testes de módulos desativados habilitam o modo completo somente no processo de teste.

Na pasta `frontend`, execute `npm test`, `npm run lint`, `npm run build` e `npm run test:e2e`. O último inicia o backend, o Vite e um MongoDB temporário, usa o Microsoft Edge instalado e encerra os processos ao terminar. As portas 5290 e 5291 precisam estar livres. O binário MongoDB 7.0.24 precisa estar disponível no cache local. O teste não baixa binários.

Os testes usam dados fictícios e não validam serviços externos reais, como Google, Cloudinary ou Mercado Pago. Os testes antigos em `frontend/e2e` permanecem como referência e não são executados pelo novo fluxo isolado.
