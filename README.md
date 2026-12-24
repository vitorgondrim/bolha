# Bolha

Rede social efêmera: ideias recebem conversa, podem se agrupar em bolhas mãe e subbolhas, vazar para o restante da rede e morrer quando perdem atividade.

## O que é necessário

- Node.js `>=20.19` e `<27`. O ambiente local usa Node 26; Node 22 também é compatível.
- Um MongoDB local ou uma instância MongoDB Atlas acessível.
- Arquivos de ambiente locais preenchidos com credenciais próprias. Nunca publique esses arquivos.
- Cloudinary configurado para usar uploads de imagem. Login Google é opcional.

## Configuração local no Windows

Para testar sem Atlas ou serviços pagos, use o ambiente isolado descrito em
[LOCAL_DEVELOPMENT.txt](backend/scripts/LOCAL_DEVELOPMENT.txt). Ele usa
`bolha_dev_test` e não carrega o `.env` habitual.

### Ambiente habitual

1. Configure o MongoDB e preencha `backend/.env` com `MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET` (diferente da chave anterior), `FRONTEND_URL=http://localhost:5173` e, se necessário, `PORT=5000`.
2. Para imagens, configure também `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET`.
3. Para login Google, configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback` no painel Google e no arquivo de ambiente do backend.
4. Em `frontend/.env`, defina `VITE_API_BASE_URL=http://localhost:5000/api`.
5. Instale as dependências uma vez em cada pasta, se ainda não estiverem instaladas:

   ```powershell
   cd backend
   npm.cmd install
   cd ..\frontend
   npm.cmd install
   ```

6. Abra dois terminais PowerShell. Em um, execute `cd backend` e `npm.cmd run dev`; no outro, `cd frontend` e `npm.cmd run dev`.
7. Acesse `http://localhost:5173`. A API responde em `http://localhost:5000/health`.

Os arquivos `.env` são locais e não devem ser enviados ao Git, compartilhados em conversas ou incluídos em capturas de tela.

O ambiente publicado recebe suas variáveis nos painéis do Render e da Vercel.
Mantenha configurações e credenciais de produção separadas das de desenvolvimento.
Os scripts de manutenção deste checkout aceitam apenas bancos locais terminados
em `_test`; não aponte esses scripts para produção.

## Verificações

Na pasta `frontend`, use `npm.cmd run lint` e `npm.cmd run build`. Na pasta `backend`, `npm.cmd test -- tests/unit` executa o teste unitário que não depende de banco. Os testes de integração usam um MongoDB temporário e precisam do binário de MongoDB disponível localmente; não os execute contra dados reais.

O pipeline de CI executa os testes de integração do backend e também instala, valida com lint e gera o build de produção do frontend antes de permitir o deploy.

Os testes E2E do Playwright iniciam seus próprios servidores e usam por padrão `mongodb://127.0.0.1:27017/bolha_e2e_test` e `http://localhost:5000/api`. Uma URI alternativa só é aceita em `E2E_MONGO_URI` quando aponta para um host local e um banco terminado em `_test`; o backend E2E não usa `MONGO_URI` de `backend/.env`, e o frontend E2E não reutiliza um servidor que possa apontar para a API de produção.

## Fluxos da aplicação

- Criar conta ou entrar; login Google depende das credenciais OAuth configuradas.
- Criar bolhas, comentar, reagir e enviar sopros.
- Explorar o feed, buscar ideias, abrir detalhes, seguir perfis e consultar notificações.
- Denunciar bolhas/comentários e ocultar perfis do próprio feed. Administradores revisam denúncias em `/moderation`; podem ocultar ou restaurar o conteúdo sem apagá-lo. Conteúdo moderado sai das superfícies públicas, mas continua acessível ao autor e à equipe administrativa. A permissão depende do campo `role: "admin"` no usuário.
- Ideias relacionadas podem formar grupos; a conversa determina a mãe e o vazamento.
- As bolhas vazadas ficam na página própria enquanto estiverem vivas; depois podem morrer por inatividade.
- Vazamento é descoberta, não fusão: a conversa original continua no próprio assunto e aparece nas notificações de pessoas ativas em outros temas. O primeiro alcance avisa até 20 pessoas; novas ondas de até 20 podem ocorrer quando alguém de fora interage, com intervalo mínimo de 2 minutos e limite de 5 ondas (até 100 pessoas). Pessoas bloqueadas e participantes do próprio grupo não recebem o convite.

## Selos de verificação

- **Popular:** 1 ponto por seguidor e 1 ponto por vazamento viralizado; o selo aparece ao alcançar 1.000 pontos.
- **Assinatura:** R$ 9,90 por mês ou R$ 99,00 por ano, com cobrança recorrente pelo Mercado Pago. O selo só é ativado após confirmação da assinatura consultada pelo backend.
- **Empresa/reconhecimento da Bolha:** concessão manual por administrador, com justificativa e histórico privado de auditoria.
- Para habilitar pagamentos, configure `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET` e `MERCADO_PAGO_WEBHOOK_URL=https://<dominio-da-api>/api/verification/webhook` no `backend/.env`, além de `FRONTEND_URL`. A URL é enviada ao Mercado Pago na criação de cada assinatura, como exigido para notificações de assinaturas. Valide primeiro em ambiente de teste; nunca use credenciais de produção localmente.
- A página `/verification` mostra os critérios, status da assinatura e opções de plano. Administradores gerenciam o reconhecimento da rede em `/admin/verifications`.

## Carteira de sopros

- A página privada `/wallet` mostra o saldo, a cota diária e o histórico de compras.
- Pacotes avulsos: 10 sopros por R$ 4,90; 30 por R$ 12,90; 75 por R$ 24,90. Sopros gratuitos são consumidos primeiro e os créditos comprados não expiram.
- O checkout e o webhook de pagamento usam a mesma configuração Mercado Pago acima. O saldo só é creditado após o backend consultar e validar a confirmação do pagamento; notificações repetidas não duplicam créditos.
- Antes de habilitar cobranças reais, defina e implemente a política de estornos/contestações: o provedor pode reverter uma cobrança após os sopros terem sido usados.

## Manutenção de dados

Os comandos de migração neste checkout exigem MONGO_URI explícita com
loopback, porta e banco terminado em _test, por exemplo
mongodb://127.0.0.1:27018/bolha_dev_test. Eles não carregam backend/.env.
Execute primeiro em uma base fictícia isolada. Migrações de produção exigem
procedimento próprio, revisão e backup verificado; estes scripts as recusam.
