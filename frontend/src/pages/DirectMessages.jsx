import { useCallback, useEffect, useState } from 'react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import useAuth from '../hooks/useAuth';

const PRIVACY_NOTICE = 'As mensagens diretas não são públicas. Administradores do Bolha podem consultar qualquer conversa para fins de segurança e moderação, mesmo sem denúncia. Evite compartilhar senhas, dados bancários ou outras informações sensíveis.';
const REPORT_REASONS = [
  ['spam', 'Spam'], ['harassment', 'Assédio'], ['hate', 'Discurso de ódio'],
  ['threats', 'Ameaça'], ['sexual', 'Conteúdo sexual'], ['other', 'Outro'],
];

export default function DirectMessages() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState([]);
  const [username, setUsername] = useState('');
  const [draft, setDraft] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reportingId, setReportingId] = useState('');
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadConversations = useCallback(async () => {
    const { data } = await api.get('/messages/conversations');
    setConversations(data.conversations || []);
  }, []);

  const loadMessages = useCallback(async (id, { quiet = false } = {}) => {
    if (!id) return;
    try {
      const { data } = await api.get(`/messages/conversations/${id}/messages`);
      setMessages(data.messages || []);
      if (!quiet) setError('');
    } catch (requestError) {
      if (!quiet) setError(requestError.response?.data?.message || 'Não foi possível abrir esta conversa.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/messages/notice'), loadConversations()])
      .then(([noticeResponse]) => { if (active) setAccepted(Boolean(noticeResponse.data.accepted)); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || 'Não foi possível carregar as mensagens.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadConversations]);

  useEffect(() => {
    if (!conversationId) { setMessages([]); return undefined; }
    loadMessages(conversationId);
    const timer = window.setInterval(() => loadMessages(conversationId, { quiet: true }), 10000);
    return () => window.clearInterval(timer);
  }, [conversationId, loadMessages]);

  const startConversation = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/messages/conversations', { username });
      await loadConversations();
      setConversationId(data.conversation.id);
      setUsername('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível iniciar a conversa.');
    } finally { setBusy(false); }
  };

  const submitMessage = async (event) => {
    event.preventDefault();
    if (!draft.trim()) return;
    if (!accepted) { setNoticeOpen(true); return; }
    setBusy(true); setError('');
    try {
      await api.post(`/messages/conversations/${conversationId}/messages`, { content: draft });
      setDraft('');
      await Promise.all([loadMessages(conversationId), loadConversations()]);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível enviar a mensagem.');
    } finally { setBusy(false); }
  };

  const acceptPrivacyNotice = async () => {
    setBusy(true); setError('');
    try {
      await api.post('/messages/notice/accept');
      setAccepted(true); setNoticeOpen(false); setConfirmed(false);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível salvar sua confirmação.');
    } finally { setBusy(false); }
  };

  const submitReport = async (messageId) => {
    setBusy(true); setError('');
    try {
      await api.post(`/messages/conversations/${conversationId}/messages/${messageId}/reports`, {
        reason: reportReason, details: reportDetails,
      });
      setReportingId(''); setReportDetails('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível denunciar a mensagem.');
    } finally { setBusy(false); }
  };

  const otherParticipant = (conversation) => conversation.participants.find((participant) => participant.id !== String(user?.id || user?._id));
  const selectedConversation = conversations.find((item) => item.id === conversationId);

  return (
    <BubbleHUD>
      <main className="mx-auto grid w-full max-w-6xl gap-5 pb-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="glass-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div><h1 className="section-heading">Mensagens</h1><p className="section-description mt-1">Conversas privadas</p></div>
          </div>
          <details className="mt-4 rounded-xl border border-white/10 bg-black/15 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-200">Sobre a privacidade</summary>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">{PRIVACY_NOTICE}</p>
          </details>
          <form onSubmit={startConversation} className="mt-4 space-y-2">
            <label htmlFor="dm-username" className="text-xs font-semibold uppercase tracking-wide text-slate-400">Nova conversa</label>
            <div className="flex gap-2">
              <input id="dm-username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="@usuário" maxLength={21} className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
              <button type="submit" disabled={busy || !username.trim()} className="rounded-xl bg-emerald-200 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">Abrir</button>
            </div>
          </form>
          <div className="mt-5 max-h-[42vh] space-y-1 overflow-y-auto lg:max-h-[65vh]">
            {loading ? <p className="p-3 text-sm text-slate-400">Carregando conversas…</p> : conversations.length === 0 ? <p className="p-3 text-sm text-slate-400">Suas conversas aparecerão aqui.</p> : conversations.map((conversation) => {
              const other = otherParticipant(conversation);
              return <button key={conversation.id} type="button" onClick={() => setConversationId(conversation.id)} className={`w-full rounded-xl px-3 py-3 text-left transition ${conversationId === conversation.id ? 'bg-emerald-200/15 text-white' : 'text-slate-300 hover:bg-white/5'}`}><span className="font-medium">@{other?.username || 'usuário'}</span>{conversation.lastMessageAt && <time className="mt-1 block text-xs text-slate-500">{new Date(conversation.lastMessageAt).toLocaleString()}</time>}</button>;
            })}
          </div>
        </aside>

        <section className="glass-card flex min-h-[60vh] flex-col overflow-hidden">
          {error && <p role="alert" className="m-4 rounded-xl border border-rose-500/30 bg-rose-950/40 p-3 text-sm text-rose-200">{error}</p>}
          {!conversationId ? <div className="m-auto max-w-sm p-8 text-center"><h2 className="text-lg font-semibold text-white">Escolha uma conversa</h2><p className="mt-2 text-sm text-slate-400">Mensagens diretas são visíveis apenas aos participantes e, para segurança e moderação, aos administradores.</p></div> : <>
            <header className="border-b border-white/10 px-4 py-4 sm:px-6"><h2 className="font-semibold text-white">{otherParticipant(selectedConversation || { participants: [] })?.username ? `@${otherParticipant(selectedConversation).username}` : 'Conversa'}</h2><p className="text-xs text-slate-400">Administradores consultam mensagens sem participar, mas não respondem em nome de ninguém.</p></header>
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
              {messages.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">Esta conversa ainda não tem mensagens.</p> : messages.map((message) => {
                const own = message.sender?.id === String(user?.id || user?._id);
                return <article key={message.id} className={`max-w-[88%] rounded-2xl border p-3 ${own ? 'ml-auto border-emerald-300/15 bg-emerald-200/10' : 'border-white/10 bg-black/15'}`}>
                  <div className="flex items-center justify-between gap-4 text-xs text-slate-400"><span>@{message.sender?.username || 'usuário'}</span><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-100">{message.content}</p>
                  <button type="button" onClick={() => { setReportingId(reportingId === message.id ? '' : message.id); setReportDetails(''); }} className="mt-2 text-xs text-slate-500 underline decoration-slate-600 underline-offset-2 hover:text-slate-300">Denunciar mensagem</button>
                  {reportingId === message.id && <div className="mt-3 space-y-2 border-t border-white/10 pt-3"><label className="block text-xs text-slate-400">Motivo<select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-white">{REPORT_REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={500} rows={2} placeholder="Detalhes opcionais" className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-white" /><button type="button" disabled={busy} onClick={() => submitReport(message.id)} className="rounded-lg border border-rose-300/30 px-3 py-2 text-xs text-rose-100 disabled:opacity-50">Enviar denúncia</button></div>}
                </article>;
              })}
            </div>
            <form onSubmit={submitMessage} className="border-t border-white/10 p-3 sm:p-4">
              {!accepted && <p className="mb-2 text-xs text-amber-100">Leia e confirme o aviso de privacidade antes do primeiro envio.</p>}
              <div className="flex items-end gap-2"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} rows={2} placeholder="Escreva uma mensagem…" aria-label="Mensagem" className="min-h-12 min-w-0 flex-1 resize-y rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" /><button type="submit" disabled={busy || !draft.trim()} className="min-h-11 rounded-xl bg-emerald-200 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">Enviar</button></div>
            </form>
          </>}
        </section>
      </main>
      {noticeOpen && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/75 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="dm-privacy-title" className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-900 p-5 shadow-2xl sm:p-7"><h2 id="dm-privacy-title" className="text-lg font-semibold text-white">Aviso de privacidade</h2><p className="mt-4 text-sm leading-relaxed text-slate-200">{PRIVACY_NOTICE}</p><label className="mt-5 flex items-start gap-3 text-sm text-slate-200"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1" /><span>Li e entendi este aviso.</span></label><div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setNoticeOpen(false)} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-slate-200">Agora não</button><button type="button" disabled={!confirmed || busy} onClick={acceptPrivacyNotice} className="rounded-xl bg-emerald-200 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">Confirmar leitura</button></div></section></div>}
    </BubbleHUD>
  );
}
