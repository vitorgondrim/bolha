# Privacidade e revisão jurídica

## Estado desta revisão

Os documentos em `/termos` e `/privacidade` são rascunhos. Antes de publicar uma versão definitiva, o responsável deve preencher controlador, canal oficial e vigência e obter revisão jurídica. Não há identidade, CNPJ, contato ou idade mínima presumidos neste documento.

## Inventário para decisão

| Dados | Finalidade observada | Decisão pendente |
| --- | --- | --- |
| E-mail, senha protegida, identificador Google, sessões e códigos temporários | Cadastro, acesso e recuperação | Confirmar base legal, prazo de sessões e códigos e procedimento de atendimento |
| Nome público, @, foto, capa, bio, temas | Perfil e identificação pública | Confirmar informações opcionais e como retirar a exposição |
| Publicações, comentários e interações | Conversa, tempo de vida e estatísticas | Confirmar bases e prazos das estatísticas mínimas |
| Denúncias e registros administrativos | Análise e moderação | Definir acesso, prazo, revisão e descarte de evidências |
| Registros de acesso e diagnóstico | Operação e cumprimento de obrigações aplicáveis | Separar registros legais de logs de diagnóstico e definir retenção |

O Mapa público fornece resumos. Novas publicações têm autoria pública. Registros antigos anônimos mantêm o mascaramento e os filtros de associação. Dados de login não devem ser usados como identidade pública. O atendimento a direitos não é totalmente automatizado.

## Retenção e fornecedores

A regra local prevê sete dias de retenção interna após expiração, com bloqueios por denúncias e moderação. Conforme informado para esta revisão, a limpeza física ainda está desligada em produção. O job exige habilitação e propriedade comprovada da mídia. Esta revisão não consultou produção. URLs de CDN, caches e backups podem persistir após exclusão. Definir prazos e responsáveis por cada sistema antes da publicação.

Confirmar contratos e regiões efetivamente usados para MongoDB, hospedagem, Google OAuth, Brevo, Cloudinary e Mercado Pago quando aplicável. Avaliar transferências internacionais e as salvaguardas da LGPD e da Resolução CD/ANPD 19/2024. Não presumir localização ou fundamento de transferência.

## Revisão jurídica necessária

- Definir controlador, canal de direitos, bases legais por finalidade, prazos de resposta, verificação de identidade e tratamento de pedidos de acesso, correção e exclusão.
- Avaliar a aplicação do Marco Civil, inclusive guarda de registros de acesso a aplicações por seis meses quando aplicável, sigilo e fornecimento conforme ordem competente. Validar também o Decreto 12.975/2026. O prazo legal não se confunde com a vida das publicações.
- O log HTTP de diagnóstico não é um repositório de registros legais de acesso. Confirmar com assessoria a obrigação aplicável, os campos necessários, inclusive endereço e porta lógica quando exigidos, controle de acesso, prazo e descarte em armazenamento separado. Esta revisão não implantou esse armazenamento.
- Definir política etária e medidas proporcionais de proteção, considerando o melhor interesse e o ECA Digital. Confirmar a aplicabilidade das exigências de aferição de idade e regulamentação vigente com assessoria jurídica.
- Revisar termos, canais de denúncia, moderação, cookies e transferências antes de aprovar a publicação dos textos.

## Fontes oficiais

- [LGPD](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [Direitos dos titulares — ANPD](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares)
- [Marco Civil da Internet](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm)
- [Decreto 12.975/2026](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d12975.htm)
- [ECA Digital](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm)
- [Orientações ECA Digital — ANPD](https://www.gov.br/anpd/pt-br/assuntos/eca-digital)
- [Transferência internacional — Resolução 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)

## Histórico Git

As regras de ignore já cobrem logs, uploads e arquivos de ambiente locais. Há remoções locais previamente preparadas de logs e de uma imagem antiga. Esses arquivos ainda podem existir em revisões antigas. Não houve reescrita de histórico. Avaliar impacto e autorização antes de qualquer remoção remota. Se houver suspeita de segredo válido, revogar no serviço correspondente e investigar exposição.
