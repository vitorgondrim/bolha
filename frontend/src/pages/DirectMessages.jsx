import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Clock3, LockKeyhole, MessageCircle, Plus, Search, Send, ShieldAlert, UserRound, X } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import useAuth from '../hooks/useAuth';

const NOTICE = 'As mensagens diretas não são públicas. Administradores do Bolha podem consultar qualquer conversa para fins de segurança e moderação, mesmo sem denúncia. Evite compartilhar senhas, dados bancários ou outras informações sensíveis.';
const REPORT_REASONS = [['spam', 'Spam'], ['harassment', 'Assédio'], ['hate', 'Discurso de ódio'], ['threats', 'Ameaça'], ['sexual', 'Conteúdo sexual'], ['other', 'Outro']];
const EMPTY_RELATIONSHIP = 'Vocês precisam se seguir para conversar.';

export default function DirectMessages() {
  const { user } = useAuth();
  const [isDesktopMap, setIsDesktopMap] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  const [conversations, setConversations] = useState([]);
  const [people, setPeople] = useState([]);
  const [desktopPeople, setDesktopPeople] = useState([]);
  const [departingPeople, setDepartingPeople] = useState([]);
  const [peopleSearchFailed, setPeopleSearchFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [duration, setDuration] = useState('24h');
  const [canSend, setCanSend] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [noticeAccepted, setNoticeAccepted] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [privacyViewOnly, setPrivacyViewOnly] = useState(false);
  const [noticeChecked, setNoticeChecked] = useState(false);
  const [showNewPapo, setShowNewPapo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [openingOnceId, setOpeningOnceId] = useState('');
  const [openedOnceContent, setOpenedOnceContent] = useState({});
  const [reportingId, setReportingId] = useState('');
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetails, setReportDetails] = useState('');
  const closeTimer = useRef(null);
  const searchTimer = useRef(null);
  const messageEndRef = useRef(null);
  const composerRef = useRef(null);
  const bubblesRef = useRef(new Map());
  const desktopPeopleRef = useRef(null);
  const departureTimersRef = useRef(new Map());

  const loadConversations = useCallback(async () => {
    const { data } = await api.get('/messages/conversations');
    setConversations(data.conversations || []);
  }, []);

  const loadMessages = useCallback(async (conversationId, quiet = false) => {
    if (!conversationId) return;
    try {
      const { data } = await api.get(`/messages/conversations/${conversationId}/messages`);
      setMessages(data.messages || []);
      setCanSend(Boolean(data.canSend));
      setBlocked(Boolean(data.blocked));
      setError('');
      window.dispatchEvent(new Event('bolha:dm-read'));
      loadConversations().catch(() => {});
    } catch (requestError) {
      if (!quiet) setError(requestError.response?.data?.message || 'Não foi possível abrir este papo.');
    }
  }, [loadConversations]);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/messages/notice'), loadConversations()])
      .then(([noticeResponse]) => { if (active) setNoticeAccepted(Boolean(noticeResponse.data.accepted)); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || 'Não foi possível carregar Mensagens.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadConversations]);

  useEffect(() => {
    const timer = window.setInterval(() => loadConversations().catch(() => {}), 20000);
    return () => window.clearInterval(timer);
  }, [loadConversations]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktopMap(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (isDesktopMap) return undefined;
    if (!showNewPapo && !query.trim() && conversations.length > 0) { setPeople([]); return undefined; }
    let active = true;
    setSearching(true);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(async () => {
      try {
        const { data } = await api.get('/messages/people', { params: { q: query.trim() } });
        if (active) { setPeople(data.people || []); setPeopleSearchFailed(false); }
      } catch (requestError) {
        if (active) { setPeopleSearchFailed(true); setError(requestError.response?.data?.message || 'Não foi possível buscar pessoas.'); }
      } finally { if (active) setSearching(false); }
    }, 180);
    return () => { active = false; window.clearTimeout(searchTimer.current); };
  }, [isDesktopMap, query, showNewPapo, conversations.length]);

  useEffect(() => {
    if (!isDesktopMap) return undefined;
    let active = true;
    let debounce;

    const fetchDesktopPeople = async (search, detectDepartures = false) => {
      if (search || !desktopPeopleRef.current) setSearching(true);
      try {
        const { data } = await api.get('/messages/people', { params: { q: search } });
        if (!active) return;
        const nextPeople = data.people || [];
        if (!search) {
          const previous = desktopPeopleRef.current;
          if (detectDepartures && previous && nextPeople.length < 30) {
            const currentIds = new Set(nextPeople.map((person) => person.id));
            const departed = previous.filter((person) => !currentIds.has(person.id));
            if (departed.length) {
              setDepartingPeople((current) => [...current.filter((person) => !departed.some((item) => item.id === person.id)), ...departed]);
              departed.forEach((person) => {
                window.clearTimeout(departureTimersRef.current.get(person.id));
                const timer = window.setTimeout(() => {
                  setDepartingPeople((current) => current.filter((item) => item.id !== person.id));
                  departureTimersRef.current.delete(person.id);
                }, 560);
                departureTimersRef.current.set(person.id, timer);
              });
            }
          }
          desktopPeopleRef.current = nextPeople;
          setDesktopPeople(nextPeople);
        } else {
          setPeople(nextPeople);
        }
        setPeopleSearchFailed(false);
      } catch (requestError) {
        if (active) {
          setPeopleSearchFailed(true);
          setError(requestError.response?.data?.message || 'Não foi possível buscar pessoas.');
        }
      } finally {
        if (active && (search || !desktopPeopleRef.current)) setSearching(false);
      }
    };

    const search = query.trim();
    debounce = window.setTimeout(() => fetchDesktopPeople(search), search ? 180 : 0);
    const refresh = window.setInterval(() => {
      if (!query.trim()) fetchDesktopPeople('', true);
    }, 20000);
    return () => {
      active = false;
      window.clearTimeout(debounce);
      window.clearInterval(refresh);
    };
  }, [isDesktopMap, query]);

  useEffect(() => {
    if (!selected?.id) return undefined;
    loadMessages(selected.id);
    const timer = window.setInterval(() => loadMessages(selected.id, true), 15000);
    return () => window.clearInterval(timer);
  }, [selected?.id, loadMessages]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  useLayoutEffect(() => {
    if (!selected || !origin) return undefined;
    const first = requestAnimationFrame(() => requestAnimationFrame(() => {
      setExpanded(true);
    }));
    return () => cancelAnimationFrame(first);
  }, [selected, origin]);

  useEffect(() => {
    if (selected && canSend) composerRef.current?.focus();
  }, [selected, canSend]);

  useEffect(() => {
    if (!selected) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') closeConversation(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useEffect(() => () => {
    departureTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    departureTimersRef.current.clear();
  }, []);

  const openConversation = async (conversation, element) => {
    if (!conversation?.id) return;
    const rect = element?.getBoundingClientRect?.() || element;
    const fallback = { left: window.innerWidth / 2 - 120, top: window.innerHeight / 2 - 90, width: 240, height: 180 };
    window.clearTimeout(closeTimer.current);
    setError('');
    setOrigin(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : fallback);
    setExpanded(false);
    setClosing(false);
    setSelected(conversation);
    setMessages([]);
    setDraft('');
    setAttachment(null);
    setOpenedOnceContent({});
  };

  const openDraftConversation = (person, element) => {
    const rect = element?.getBoundingClientRect?.();
    const currentUser = { id: user?.id || user?._id, username: user?.username, avatarUrl: user?.avatarUrl };
    const peer = { id: person.id, username: person.username, avatarUrl: person.avatarUrl };
    window.clearTimeout(closeTimer.current);
    setError('');
    setOrigin(rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : { left: window.innerWidth / 2 - 120, top: window.innerHeight / 2 - 90, width: 240, height: 180 });
    setExpanded(false);
    setClosing(false);
    setSelected({ id: null, isDraft: true, participants: [currentUser, peer] });
    setMessages([]);
    setCanSend(true);
    setBlocked(false);
    setDraft('');
    setAttachment(null);
    setOpenedOnceContent({});
    setShowNewPapo(false);
  };

  const startPapo = async (person, event) => {
    const originElement = event.currentTarget;
    const rect = originElement.getBoundingClientRect();
    const originRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/messages/conversations', { username: person.username });
      await loadConversations();
      setShowNewPapo(false);
      await openConversation(data.conversation, originRect);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível começar este papo.');
    } finally { setBusy(false); }
  };

  function closeConversation() {
    setExpanded(false);
    setClosing(true);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setSelected(null);
      setOrigin(null);
      setClosing(false);
      setDraft('');
      setAttachment(null);
      setOpenedOnceContent({});
    }, 240);
  }

  const peer = selected?.participants?.find((participant) => String(participant.id) !== String(user?.id || user?._id));
  const activePapos = conversations;
  const desktopPeopleForMap = query.trim() ? people : desktopPeople;
  const conversationsByPerson = new Map();
  conversations.forEach((conversation) => {
    const other = conversation.participants?.find((participant) => String(participant.id) !== String(user?.id || user?._id));
    if (!other) return;
    const entry = conversationsByPerson.get(other.id) || { latestConversation: conversation, unread: false };
    entry.unread ||= Boolean(conversation.lastMessage?.unread);
    conversationsByPerson.set(other.id, entry);
  });
  const desktopMapPeople = desktopPeopleForMap.map((person) => ({
    ...person,
    ...conversationsByPerson.get(person.id),
  }));
  const visibleMapPeople = query.trim()
    ? desktopMapPeople
    : [...desktopMapPeople, ...departingPeople
      .filter((departing) => !desktopMapPeople.some((person) => person.id === departing.id))
      .map((person) => ({ ...person, isDeparting: true, ...conversationsByPerson.get(person.id) }))];

  const sendCurrentDraft = async () => {
    const content = draft.trim();
    if ((!content && !attachment) || !selected || !canSend) return;
    let payload = { content, duration };
    if (attachment) {
      payload = new FormData();
      payload.append('content', content);
      payload.append('duration', duration);
      payload.append('media', attachment);
    }
    let conversation = selected;
    if (selected.isDraft) {
      const peerToStart = selected.participants?.find((participant) => String(participant.id) !== String(user?.id || user?._id));
      const { data: created } = await api.post('/messages/conversations', { username: peerToStart.username });
      conversation = created.conversation;
      setSelected(conversation);
      setConversations((current) => [conversation, ...current]);
    }
    const { data } = await api.post(`/messages/conversations/${conversation.id}/messages`, payload);
    setMessages((current) => [...current, data.message]);
    setDraft('');
    setAttachment(null);
    await loadConversations();
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    if ((!draft.trim() && !attachment) || !selected || !canSend || busy) return;
    if (!noticeAccepted) { setNoticeOpen(true); return; }
    setBusy(true);
    setError('');
    try { await sendCurrentDraft(); }
    catch (requestError) {
      const message = requestError.response?.data?.message || 'Não foi possível enviar a mensagem.';
      if (requestError.response?.status === 403 && message === EMPTY_RELATIONSHIP) setCanSend(false);
      setError(message);
    } finally { setBusy(false); }
  };

  const acceptNoticeAndSend = async () => {
    if (!noticeChecked) return;
    setBusy(true);
    try {
      await api.post('/messages/notice/accept');
      setNoticeAccepted(true);
      setNoticeOpen(false);
      setNoticeChecked(false);
      await sendCurrentDraft();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível registrar a leitura do aviso.');
    } finally { setBusy(false); }
  };

  const openOnce = async (messageId) => {
    setOpeningOnceId(messageId);
    try {
      const { data } = await api.post(`/messages/conversations/${selected.id}/messages/${messageId}/open-once`);
      setOpenedOnceContent((current) => ({ ...current, [messageId]: data.message }));
      setMessages((current) => current.map((message) => message.id === messageId
        ? { ...message, oneTimeState: 'opened', canOpenOnce: false }
        : message));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Esta mensagem não pode mais ser aberta.');
      loadMessages(selected.id, true);
    } finally { setOpeningOnceId(''); }
  };

  const closeOnce = async (messageId) => {
    setOpenedOnceContent((current) => {
      const next = { ...current };
      delete next[messageId];
      return next;
    });
    try { await api.post(`/messages/conversations/${selected.id}/messages/${messageId}/close-once`); }
    catch { setError('A mensagem foi fechada nesta tela. A limpeza da mídia será concluída pela expiração.'); }
  };

  const submitReport = async (messageId) => {
    try {
      await api.post(`/messages/conversations/${selected.id}/messages/${messageId}/reports`, { reason: reportReason, details: reportDetails });
      setReportingId('');
      setReportDetails('');
      setError('Denúncia enviada para análise.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível enviar a denúncia.');
    }
  };

  const blockPeer = async () => {
    if (!peer) return;
    setBusy(true);
    try {
      await api.post(`/users/block/${peer.id}`);
      setCanSend(false);
      setBlocked(true);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível bloquear esta pessoa.');
    } finally { setBusy(false); }
  };

  return (
    <BubbleHUD>
      <main className="dm-real">
        <header className="dm-real__header">
          <div><span className="dm-real__eyebrow">CONVERSAS PRIVADAS</span><h1>Mensagens</h1><p>Encontre alguém que segue seu caminho e comece um papo efêmero.</p></div>
          <div className="dm-real__header-actions"><button className="dm-real__privacy-link" type="button" onClick={() => { setPrivacyViewOnly(true); setNoticeOpen(true); }}>Privacidade</button><button className="dm-real__new-button" type="button" onClick={() => { setShowNewPapo((open) => !open); setQuery(''); }}><Plus size={17} /> Novo papo</button></div>
        </header>

        {error && <p className={`dm-real__feedback${error === 'Denúncia enviada para análise.' ? ' dm-real__feedback--success' : ''}`} role="status">{error}</p>}

        <div className="dm-real__mobile-entry">
          <section className="dm-real__search-panel" aria-label="Buscar pessoa para iniciar um papo">
              <label className="dm-real__search"><Search size={18} aria-hidden="true" /><input autoFocus={!isDesktopMap} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar pessoa por nome ou @" aria-label="Buscar pessoa por nome ou @" /><button type="button" onClick={() => setQuery('')} aria-label="Limpar busca"><X size={18} /></button></label>
              <p className="dm-real__search-hint">Só aparecem pessoas que seguem você e que você também segue.</p>
              {(showNewPapo || query.trim() || (!conversations.length && !loading)) && (searching ? <p className="dm-real__inline-state">Buscando pessoas…</p> : people.length ? (
                <div className="dm-real__people">
                  {people.map((person) => (
                    <button className="dm-real__person-bubble" type="button" key={person.id} disabled={busy} onClick={(event) => startPapo(person, event)}>
                      <Avatar src={person.avatarUrl} username={person.username} /><span>@{person.username}</span><small>Começar conversa</small>
                    </button>
                  ))}
                </div>
              ) : query ? <p className="dm-real__inline-state">Nenhuma pessoa elegível encontrada.</p> : null)}
          </section>

          {loading ? <p className="dm-real__inline-state">Carregando conversas…</p> : conversations.length ? (
            <section className="dm-real__table" aria-label="Papos ativos">
              {conversations.map((conversation, index) => {
                const other = conversation.participants?.find((participant) => String(participant.id) !== String(user?.id || user?._id));
                if (!other) return null;
                const unread = Boolean(conversation.lastMessage?.unread);
                return (
                  <button
                    className={`dm-real__bubble${unread ? ' dm-real__bubble--unread' : ''}`}
                    key={conversation.id}
                    ref={(element) => { if (element) bubblesRef.current.set(conversation.id, element); else bubblesRef.current.delete(conversation.id); }}
                    type="button"
                    aria-label={`Abrir papo com @${other.username}${unread ? ', mensagem não lida' : ''}`}
                    onClick={(event) => openConversation(conversation, event.currentTarget)}
                  >
                    {unread && <span className="dm-real__unread-dot" aria-label="Mensagem não lida" />}
                    <Avatar src={other.avatarUrl} username={other.username} />
                    <strong>@{other.username}</strong>
                    <span className="dm-real__preview">{conversation.lastMessage?.preview || 'Papo pronto para começar'}</span>
                    <small>{conversation.lastMessage ? (conversation.lastMessage.duration === 'once' ? 'Visualização única' : `Expira ${conversation.lastMessage.duration === '1h' ? 'em 1 hora' : 'em até 24 horas'}`) : 'Sem mensagens ainda'}</small>
                    <span className="dm-real__papo-index">Papo {index + 1}</span>
                  </button>
                );
              })}
            </section>
          ) : !query.trim() && !people.length && !searching && !peopleSearchFailed ? (
            <section className="dm-real__empty" aria-live="polite">
              <span className="dm-real__empty-bubble"><MessageCircle size={27} /></span>
              <h2>Ainda não há pessoas disponíveis</h2>
              <p>Para começar um papo, você e a outra pessoa precisam se seguir. Quando houver alguém elegível, aparecerá aqui.</p>
              <Link className="dm-real__map-link" to="/feed">Voltar ao mapa</Link>
            </section>
          ) : null}
        </div>

        <section className="dm-real__desktop-map" aria-label="Mapa de pessoas para mensagens">
          <div className="dm-real__desktop-toolbar">
            <button className="dm-real__privacy-link" type="button" onClick={() => { setPrivacyViewOnly(true); setNoticeOpen(true); }}>Privacidade</button>
            <label className="dm-real__search dm-real__desktop-search"><Search size={17} aria-hidden="true" /><input autoFocus={isDesktopMap} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar pessoa" aria-label="Buscar pessoa" /><button type="button" onClick={() => setQuery('')} aria-label="Limpar busca"><X size={17} /></button></label>
          </div>
          <div className="dm-real__desktop-canvas">
            {loading || (searching && !desktopPeople.length) ? <p className="dm-real__inline-state">Carregando pessoas…</p> : visibleMapPeople.length ? (
              <div className="dm-real__desktop-people" aria-label="Pessoas elegíveis">
                {visibleMapPeople.map((person, index) => (
                  <button
                    className={`dm-real__desktop-person${person.unread ? ' dm-real__desktop-person--unread' : ''}${person.isDeparting ? ' dm-real__desktop-person--popping' : ''}`}
                    key={person.id}
                    type="button"
                    disabled={busy || person.isDeparting}
                    aria-label={`Abrir conversa com @${person.username}${person.unread ? ', mensagens não lidas' : ''}`}
                    onClick={(event) => person.latestConversation && !showNewPapo
                      ? openConversation(person.latestConversation, event.currentTarget)
                      : !person.latestConversation && !showNewPapo
                        ? openDraftConversation(person, event.currentTarget)
                        : startPapo(person, event)}
                    style={desktopFloatStyle(person, index)}
                  >
                    {person.unread && <span className="dm-real__unread-dot" aria-label="Mensagem não lida" />}
                    <Avatar src={person.avatarUrl} username={person.username} />
                    <strong>@{person.username}</strong>
                  </button>
                ))}
              </div>
            ) : query.trim() ? (
              <p className="dm-real__inline-state">Nenhuma pessoa elegível encontrada.</p>
            ) : peopleSearchFailed ? (
              <p className="dm-real__inline-state">Não foi possível carregar as pessoas agora.</p>
            ) : (
              <section className="dm-real__desktop-empty" aria-live="polite">
                <span className="dm-real__empty-bubble"><MessageCircle size={25} /></span>
                <h2>Ainda não há pessoas disponíveis</h2>
                <p>Você e a outra pessoa precisam se seguir para iniciar um papo.</p>
                <Link className="dm-real__map-link" to="/feed">Voltar ao mapa</Link>
              </section>
            )}
          </div>
        </section>
      </main>

      {selected && origin && createPortal((
        <div className={`dm-real__stage${expanded ? ' dm-real__stage--visible' : ''}`} onClick={(event) => { if (event.target === event.currentTarget) closeConversation(); }} role="presentation">
          <section className={`dm-real__dialog${expanded ? ' dm-real__dialog--expanded' : ''}${closing ? ' dm-real__dialog--closing' : ''}`} role="dialog" aria-modal="true" aria-label={`Papo com @${peer?.username || 'pessoa'}`} style={{ '--dm-origin-left': `${origin.left}px`, '--dm-origin-top': `${origin.top}px`, '--dm-origin-width': `${origin.width}px`, '--dm-origin-height': `${origin.height}px` }}>
            <header className="dm-real__chat-header">
              <button type="button" className="dm-real__back" aria-label="Voltar às mensagens" onClick={closeConversation}><ArrowLeft size={19} /></button>
              <Avatar src={peer?.avatarUrl} username={peer?.username || ''} />
              <div className="dm-real__chat-identity"><strong>@{peer?.username || 'pessoa'}</strong><small>Este papo expira mensagem por mensagem</small></div>
              <button type="button" className="dm-real__new-papo" onClick={() => { closeConversation(); setShowNewPapo(true); setQuery(''); }}><Plus size={15} /> Novo papo</button>
              <button type="button" className="dm-real__icon-button" onClick={blockPeer} disabled={busy} aria-label="Bloquear pessoa" title="Bloquear pessoa"><ShieldAlert size={18} /></button>
              <button type="button" className="dm-real__icon-button" onClick={closeConversation} aria-label="Fechar papo"><X size={18} /></button>
            </header>

            {activePapos.length > 1 && <nav className="dm-real__papo-switcher" aria-label="Papos ativos">{activePapos.map((item, index) => {
              const person = item.participants?.find((participant) => String(participant.id) !== String(user?.id || user?._id));
              const samePersonIndex = activePapos.slice(0, index + 1).filter((entry) => entry.participants?.some((participant) => String(participant.id) === String(person?.id))).length;
              return <button type="button" key={item.id} className={item.id === selected.id ? 'is-active' : ''} aria-current={item.id === selected.id ? 'true' : undefined} onClick={(event) => openConversation(item, bubblesRef.current.get(item.id) || event.currentTarget)}>@{person?.username || 'pessoa'} · Papo {samePersonIndex}</button>;
            })}<button type="button" onClick={() => { closeConversation(); setShowNewPapo(true); }}>＋ Novo papo</button></nav>}

            <div className="dm-real__message-history" aria-live="polite">
              {!messages.length && <div className="dm-real__chat-empty"><MessageCircle size={23} /><p>Este papo começa com vocês. Escreva a primeira mensagem.</p></div>}
              {messages.map((message) => {
                const mine = String(message.sender?.id) === String(user?.id || user?._id);
                const onceContent = openedOnceContent[message.id];
                return (
                  <article className={`dm-real__message${mine ? ' dm-real__message--mine' : ''}`} key={message.id}>
                    {message.duration === 'once' ? (
                      onceContent !== undefined ? <div className="dm-real__once-open">{onceContent.content && <p>{onceContent.content}</p>}{onceContent.mediaUrl && <PrivateMessageMedia path={onceContent.mediaUrl} />}<button type="button" onClick={() => closeOnce(message.id)}>Fechar mensagem</button></div>
                        : message.canOpenOnce ? <div className="dm-real__once-closed-wrap"><button className="dm-real__once-closed" type="button" disabled={openingOnceId === message.id} onClick={() => openOnce(message.id)}><LockKeyhole size={16} />{openingOnceId === message.id ? 'Abrindo…' : 'Abrir mensagem'}</button><small>Ver uma vez · expira em até 24 h</small></div>
                          : <p className="dm-real__once-label"><LockKeyhole size={15} />{mine ? 'Visualização única enviada' : 'Esta mensagem já foi aberta.'}</p>
                    ) : <>{message.content && <p>{message.content}</p>}{message.mediaUrl && <PrivateMessageMedia path={message.mediaUrl} />}</>}
                    {message.duration !== 'once' && <small><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time><span>{message.duration === '1h' ? '· 1 h' : '· 24 h'}</span>{mine && <Check size={13} aria-label="Enviada" />}</small>}
                    {!mine && <button className="dm-real__report" type="button" onClick={() => setReportingId(reportingId === message.id ? '' : message.id)}>Denunciar</button>}
                    {reportingId === message.id && <div className="dm-real__report-form"><label>Motivo<select value={reportReason} onChange={(event) => setReportReason(event.target.value)}>{REPORT_REASONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><textarea maxLength={500} rows={2} placeholder="Detalhes opcionais" value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} /><button type="button" onClick={() => submitReport(message.id)}>Enviar denúncia</button></div>}
                  </article>
                );
              })}
              <span ref={messageEndRef} />
            </div>

            {!canSend && <p className="dm-real__warning" role="status">{blocked ? 'Este papo está bloqueado. O histórico disponível continua visível.' : EMPTY_RELATIONSHIP}</p>}
            <form id="dm-real-composer" className="dm-real__composer" onSubmit={sendMessage}>
              <label className="dm-real__duration"><Clock3 size={17} aria-hidden="true" /><span className="sr-only">Duração da mensagem</span><select aria-label="Duração da mensagem" value={duration} onChange={(event) => setDuration(event.target.value)} disabled={!canSend}><option value="24h">24 horas</option><option value="1h">1 hora</option><option value="once">Ver uma vez</option></select></label>
              <textarea ref={composerRef} aria-label="Escreva uma mensagem" disabled={!canSend} maxLength={2000} rows={1} value={draft} placeholder={canSend ? 'Escreva uma mensagem…' : 'Envio pausado'} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <label className="dm-real__attach" aria-label="Anexar imagem"><Plus size={18} aria-hidden="true" /><input type="file" accept="image/jpeg,image/png,image/gif,image/webp" disabled={!canSend} onChange={(event) => {
                const file = event.target.files?.[0];
                if (file && file.size > 5 * 1024 * 1024) { setError('A imagem deve ter até 5 MB.'); event.target.value = ''; return; }
                setAttachment(file || null);
              }} /></label>
              <button type="submit" disabled={!canSend || (!draft.trim() && !attachment) || busy} aria-label="Enviar mensagem"><Send size={18} /></button>
            </form>
            {attachment && <p className="dm-real__attachment-name">Imagem anexada: {attachment.name} <button type="button" onClick={() => setAttachment(null)}>Remover</button></p>}
            <p className="dm-real__expiry-note">Cada mensagem expira no prazo escolhido. Visualização única só é consumida quando o destinatário a abre.</p>
          </section>
        </div>
      ), document.body)}

      {noticeOpen && createPortal(<div className="dm-real__notice-stage"><section className="dm-real__notice-dialog" role="dialog" aria-modal="true" aria-labelledby="dm-real-notice-title"><h2 id="dm-real-notice-title">Privacidade das mensagens</h2><p>{NOTICE}</p>{!privacyViewOnly && <label><input type="checkbox" checked={noticeChecked} onChange={(event) => setNoticeChecked(event.target.checked)} /> Li e entendi o aviso.</label>}<div><button type="button" onClick={() => { setNoticeOpen(false); setPrivacyViewOnly(false); }}>{privacyViewOnly ? 'Fechar' : 'Cancelar'}</button>{!privacyViewOnly && <button type="button" disabled={!noticeChecked || busy} onClick={acceptNoticeAndSend}>Continuar e enviar</button>}</div></section></div>, document.body)}
    </BubbleHUD>
  );
}

function desktopFloatStyle(person, index) {
  const hash = [...String(person.id || person.username)].reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 7);
  const amplitudeX = 16 + (hash % 8);
  const amplitudeY = 10 + ((hash >>> 4) % 7);
  const directionX = (hash & 1) ? 1 : -1;
  const directionY = (hash & 2) ? 1 : -1;
  const variant = hash % 3;
  const paths = [
    [[directionX * amplitudeX, -directionY * amplitudeY], [-directionX * amplitudeX * 0.48, directionY * amplitudeY * 0.72], [-directionX * amplitudeX, -directionY * amplitudeY * 0.5], [directionX * amplitudeX * 0.42, directionY * amplitudeY]],
    [[-directionX * amplitudeX * 0.62, directionY * amplitudeY], [directionX * amplitudeX, -directionY * amplitudeY * 0.42], [directionX * amplitudeX * 0.38, directionY * amplitudeY * 0.68], [-directionX * amplitudeX, -directionY * amplitudeY * 0.58]],
    [[directionX * amplitudeX * 0.5, directionY * amplitudeY], [-directionX * amplitudeX, -directionY * amplitudeY * 0.58], [directionX * amplitudeX, -directionY * amplitudeY], [-directionX * amplitudeX * 0.36, directionY * amplitudeY * 0.64]],
  ];
  const pathStyle = Object.fromEntries(paths[variant].flatMap(([x, y], pointIndex) => [
    [`--dm-point-${pointIndex + 1}-x`, `${x.toFixed(1)}px`],
    [`--dm-point-${pointIndex + 1}-y`, `${y.toFixed(1)}px`],
  ]));
  return {
    ...pathStyle,
    '--dm-float-phase': `${-(hash % 410) / 10}s`,
    '--dm-float-duration': `${27 + (hash % 17)}s`,
    '--dm-start-y': `${((index % 3) - 1) * 30}px`,
    '--dm-float-path': `dm-person-float-${String.fromCharCode(97 + variant)}`,
    '--dm-grid-order': index,
  };
}

function Avatar({ src, username }) {
  return src
    ? <img className="dm-real__avatar" src={src} alt={`Foto de @${username}`} loading="lazy" />
    : <span className="dm-real__avatar dm-real__avatar--empty" aria-label={`Sem foto para @${username}`}><UserRound size={22} /></span>;
}

function PrivateMessageMedia({ path }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    api.get(path, { responseType: 'blob' }).then(({ data }) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(data);
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  if (failed) return <span className="dm-real__media-error">A mídia não está disponível.</span>;
  if (!url) return <span className="dm-real__media-loading">Abrindo imagem…</span>;
  return <img className="dm-real__message-media" src={url} alt="Imagem enviada nesta mensagem" />;
}
