import { Link } from 'react-router-dom';

const documents = {
  terms: {
    title: 'Termos de Uso',
    sections: [
      ['Sobre o Bolha', 'O Bolha é uma rede social de conversas com tempo de vida. O Mapa apresenta resumos de publicações públicas ativas. Para publicar e participar, é necessário entrar na conta.'],
      ['Sua conta', 'Informe dados corretos e proteja seu acesso. O cadastro por e-mail exige confirmação de titularidade. O acesso pelo Google depende da autenticação pelo provedor. Não compartilhe senhas, códigos ou sessões.'],
      ['Participação', 'Publique somente conteúdo que você tenha direito de compartilhar. Não assedie, ameace, discrimine nem divulgue dados pessoais de terceiros sem autorização. As novas publicações mostram sua identidade pública no Bolha.'],
      ['Recados', 'O rascunho prevê recados públicos ou reservados no perfil. Um recado reservado só se torna público com consentimento das duas pessoas. Denúncias e bloqueios podem ser usados para sinalizar abuso. As condições finais dependem de revisão.'],
      ['Vida das bolhas', 'As interações podem renovar a vida de uma bolha dentro do limite do serviço. Após expirar, a publicação e seus comentários deixam de estar disponíveis aos usuários. A retenção interna prevista é de sete dias, com exceções para denúncias e obrigações legais. A limpeza física em produção ainda não está habilitada pelo serviço.'],
      ['Denúncias e moderação', 'Use a denúncia para sinalizar conteúdo. A equipe autorizada pode restringir conteúdo após análise e preservar evidências necessárias. O canal para solicitar revisão ainda precisa ser definido.'],
      ['Contato e alterações', 'O canal oficial de contato ainda precisa ser definido. A data de vigência e as condições finais dependem de revisão do responsável pelo serviço.'],
    ],
  },
  privacy: {
    title: 'Política de Privacidade',
    sections: [
      ['Responsável e contato', 'Controlador [CONTROLADOR A DEFINIR]. Canal oficial para privacidade [CANAL OFICIAL A DEFINIR]. Não envie senhas ou códigos de acesso por esse canal.'],
      ['Dados e finalidades', 'Para criar e proteger a conta, o Bolha trata e-mail, identificador de acesso, senha protegida ou identificação fornecida pelo Google, além de dados de sessão. Perfil, publicações e interações são usados para exibir a experiência social. Denúncias e registros de moderação apoiam a análise de abusos. As bases legais e prazos finais devem ser confirmados pelo controlador.'],
      ['O que é público', 'Nome de exibição, @usuário, foto, informações públicas do perfil e novas publicações podem ser vistos por outras pessoas. Publicações antigas feitas sob promessa de anonimato mantêm a proteção de autoria. Evite incluir dados pessoais no texto ou nas imagens.'],
      ['Recados reservados', 'O recado reservado é visível ao remetente e ao destinatário. A equipe com permissão específica pode acessar evidências denunciadas para moderação ou segurança, com motivo registrado. O recado permanece até exclusão ou remoção aplicável. A política final de retenção e atendimento ainda precisa de revisão.'],
      ['Sessão e serviços', 'Cookies ou mecanismos de sessão mantêm o acesso à conta. O Google participa quando você escolhe entrar com Google. O envio de códigos por e-mail pode usar Brevo e imagens podem ser armazenadas no Cloudinary. Hospedagem, banco de dados e serviços de pagamento, quando utilizados, também podem tratar dados necessários à operação. A lista e os locais de tratamento precisam ser confirmados pelo responsável.'],
      ['Retenção e mídias', 'Após a expiração, a bolha e seus comentários deixam de estar disponíveis aos usuários. A retenção interna prevista é de sete dias, com exceções para denúncias, moderação e obrigações legais. A limpeza física em produção ainda não está habilitada pelo serviço; o prazo de exclusão não é garantido. A exclusão de mídias depende da titularidade. URLs já compartilhadas, caches e cópias de segurança podem permanecer acessíveis por algum tempo. Estatísticas mínimas e conquistas podem ser preservadas sem o conteúdo removido.'],
      ['Registros e transferências', 'Registros necessários à segurança e ao cumprimento de obrigações legais podem ser mantidos por prazo próprio. Alguns fornecedores podem tratar dados fora do Brasil. O controlador deve informar os mecanismos e salvaguardas aplicáveis antes da versão definitiva.'],
      ['Seus direitos', 'Você pode editar dados disponíveis no perfil e solicitar confirmação de tratamento, acesso, correção, informações sobre compartilhamento e, quando aplicável, exclusão, oposição ou outros direitos previstos na LGPD. A análise pode exigir comprovação de identidade e considerar obrigações de retenção. Não há garantia de exclusão automática.'],
      ['Crianças e adolescentes', 'A política de idade e as medidas de proteção aplicáveis ainda precisam ser definidas pelo controlador, considerando o melhor interesse de crianças e adolescentes e a legislação brasileira.'],
    ],
  },
};

export default function LegalPage({ kind }) {
  const document = documents[kind];
  return <main className="min-h-dvh bg-[#0d1713] px-5 py-8 text-[#d5ebdf]">
    <article className="mx-auto max-w-2xl space-y-6">
      <Link to="/access" className="inline-block underline underline-offset-4">Voltar à entrada</Link>
      <h1 className="text-3xl font-semibold">{document.title}</h1>
      <p className="rounded-lg border border-[#759d89] p-3 text-sm">Rascunho para revisão jurídica. Vigência [DATA A DEFINIR].</p>
      {document.sections.map(([title, text]) => <section key={title} className="space-y-2">
        <h2 className="text-xl font-semibold">{title}</h2><p className="leading-relaxed">{text}</p>
      </section>)}
      <nav aria-label="Documentos legais" className="flex flex-wrap gap-5">
        <Link to="/termos" className="underline">Termos de Uso</Link>
        <Link to="/privacidade" className="underline">Política de Privacidade</Link>
      </nav>
    </article>
  </main>;
}
