import { useState } from 'react';
import api from '../services/api';

export default function AdminDirectMessageReview() {
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState('');
  const [conversations, setConversations] = useState([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = async (event) => {
    event.preventDefault();
    if (!reason.trim()) { setError('Informe o motivo antes de consultar.'); return; }
    setLoading(true); setError(''); setSelected(null); setMessages([]); setReports([]);
    try {
      const { data } = await api.post('/moderation/direct-messages/search', { query, reason, page: 1 });
      setConversations(data.conversations || []);
      setSearchPage(1);
      setSearchHasMore(Boolean(data.hasMore));
      if (!data.conversations?.length) setError('Nenhuma conversa encontrada.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível pesquisar conversas.');
    } finally { setLoading(false); }
  };

  const loadMoreConversations = async () => {
    setLoading(true); setError('');
    try {
      const page = searchPage + 1;
      const { data } = await api.post('/moderation/direct-messages/search', { query, reason, page });
      setConversations((current) => [...current, ...(data.conversations || [])]);
      setSearchPage(page);
      setSearchHasMore(Boolean(data.hasMore));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível carregar mais conversas.');
    } finally { setLoading(false); }
  };

  const openConversation = async (conversation, before = null) => {
    setLoading(true); setError('');
    try {
      const { data } = await api.post(`/moderation/direct-messages/${conversation.id}/messages`, { reason, ...(before ? { before } : {}) });
      setSelected(data.conversation);
      setMessages((current) => before ? [...data.messages, ...current] : data.messages);
      setNextCursor(data.nextCursor);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível abrir a conversa.');
    } finally { setLoading(false); }
  };

  const loadReportedMessages = async () => {
    if (!reason.trim()) { setError('Informe o motivo antes de consultar denúncias de mensagens.'); return; }
    setLoading(true); setError('');
    try {
      const { data } = await api.post('/moderation/direct-message-reports', { reason, status: 'pending' });
      setReports(data.reports || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível consultar as denúncias de DMs.');
    } finally { setLoading(false); }
  };

  const participantLabel = (conversation) => (conversation?.participants || []).map(({ username }) => `@${username}`).join(' · ');

  return (
    <section className="space-y-4 rounded-3xl border border-amber-200/15 bg-slate-900/70 p-4 sm:p-6">
      <header>
        <h2 className="text-lg font-semibold text-white">Consulta administrativa de mensagens</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">Mensagens diretas não são públicas. Administradores podem consultar qualquer conversa para segurança e moderação, mesmo sem denúncia. Cada consulta é registrada com administrador, horário, conversa e motivo. Esta área é somente para leitura: não permite responder, editar, apagar ou exportar mensagens.</p>
      </header>

      <form onSubmit={search} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
        <label className="text-xs text-slate-400">@usuário ou ID da conversa<input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={80} required className="mt-1 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" placeholder="@usuario ou ID" /></label>
        <label className="text-xs text-slate-400">Motivo obrigatório<input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} required className="mt-1 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" placeholder="Ex.: análise de denúncia ou segurança" /></label>
        <button type="submit" disabled={loading} className="self-end rounded-xl border border-amber-200/30 px-4 py-3 text-sm text-amber-100 disabled:opacity-50">Pesquisar</button>
      </form>

      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/40 p-3 text-sm text-rose-200">{error}</p>}

      {conversations.length > 0 && <div className="space-y-2"><h3 className="text-sm font-medium text-slate-200">Conversas encontradas</h3>{conversations.map((conversation) => <div key={conversation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/15 p-3"><div className="min-w-0"><p className="text-sm text-white">{participantLabel(conversation)}</p><code className="break-all text-xs text-slate-500">{conversation.id}</code></div><button type="button" disabled={loading} onClick={() => openConversation(conversation)} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">Abrir leitura</button></div>)}{searchHasMore && <button type="button" disabled={loading} onClick={loadMoreConversations} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">Carregar mais conversas</button>}</div>}

      <div className="border-t border-white/10 pt-4"><button type="button" disabled={loading} onClick={loadReportedMessages} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-slate-200 disabled:opacity-50">Consultar denúncias de DMs pendentes</button></div>
      {reports.length > 0 && <div className="space-y-3">{reports.map((report) => <article key={report.id} className="rounded-xl border border-rose-300/15 bg-rose-950/15 p-4"><p className="text-xs text-slate-400">Denúncia de @{report.reporter || 'usuário'} · {report.reason} · {new Date(report.createdAt).toLocaleString()}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-100">{report.message?.content || 'A mensagem não está mais disponível.'}</p>{report.details && <p className="mt-2 text-sm text-slate-400">Detalhes: {report.details}</p>}</article>)}</div>}

      {selected && <section className="space-y-3 border-t border-white/10 pt-4"><div><h3 className="font-semibold text-white">Leitura da conversa</h3><p className="text-xs text-slate-400">{participantLabel(selected)} · cada carregamento é registrado</p></div>{nextCursor && <button type="button" disabled={loading} onClick={() => openConversation(selected, nextCursor)} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-200 disabled:opacity-50">Carregar mensagens anteriores</button>}{messages.length === 0 ? <p className="text-sm text-slate-400">Esta conversa não tem mensagens.</p> : messages.map((message) => <article key={message.id} className="rounded-xl border border-white/10 bg-black/15 p-3"><div className="flex flex-wrap justify-between gap-2 text-xs text-slate-400"><span>@{message.sender?.username || 'usuário'}</span><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-100">{message.content}</p></article>)}</section>}
    </section>
  );
}
