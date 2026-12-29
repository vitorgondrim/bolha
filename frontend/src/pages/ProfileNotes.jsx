import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import BubbleHUD from '../components/BubbleHUD';
import useAuth from '../hooks/useAuth';
import api from '../services/api';
import '../styles/profile-notes.css';

export default function ProfileNotes() {
  const { username } = useParams();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [notes, setNotes] = useState([]);
  const [next, setNext] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [composing, setComposing] = useState(false);
  const [text, setText] = useState('');
  const [visibility, setVisibility] = useState('private');
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState('');
  const [canModerate, setCanModerate] = useState(false);
  const requestVersion = useRef(0);
  const focusRegion = useRef(null);
  const noteTrigger = useRef(null);
  const ownWall = user?.username?.toLowerCase() === username?.toLowerCase();
  const wall = '/recados/wall/' + encodeURIComponent(username);

  const load = useCallback(async (cursor) => {
    const version = ++requestVersion.current;
    if (!cursor) setStatus('loading');
    try {
      const { data } = await api.get(wall, { params: cursor ? { cursor } : undefined, skipAuthRedirect: true });
      if (version !== requestVersion.current) return;
      setNotes(previous => cursor ? [...previous, ...data.notes] : data.notes);
      setNext(data.next);
      setStatus('ready');
    } catch { if (version === requestVersion.current) setStatus('error'); }
  }, [wall]);

  useEffect(() => {
    setSelected(null); setNotes([]); setNext(null); setError(''); setText(''); setVisibility('private');
    setReporting(false); setReason('');
    setComposing(params.get('compose') === '1' && !!user && !ownWall);
    load();
    return () => { requestVersion.current += 1; };
    // A troca de mural ou sessão recarrega a projeção de visibilidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wall, user?.username, load]);
  useEffect(() => {
    if (selected) {
      focusRegion.current?.focus({ preventScroll: true });
      focusRegion.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }, [selected]);
  useEffect(() => {
    let active = true;
    setCanModerate(false);
    if (['admin', 'moderator'].includes(user?.role)) {
      api.get('/recados/capabilities', { skipAuthRedirect: true })
        .then(({ data }) => { if (active) setCanModerate(data.canModerate === true); }).catch(() => {});
    }
    return () => { active = false; };
  }, [user?.role]);

  function closeCompose() {
    setComposing(false);
    if (params.has('compose')) { const updated = new URLSearchParams(params); updated.delete('compose'); setParams(updated, { replace: true }); }
  }
  async function action(operation) {
    if (busy) return;
    setBusy(true); setError('');
    try { await operation(); }
    catch (err) { setError(err.response?.data?.message || 'Não foi possível concluir. Tente novamente.'); }
    finally { setBusy(false); }
  }
  function send(event) {
    event.preventDefault();
    action(async () => {
      await api.post(wall, { text, visibility });
      setText(''); setVisibility('private'); closeCompose(); setSelected(null);
      await load();
    });
  }
  function mutate(path, method = 'post', body = {}) {
    action(async () => {
      await api[method]('/recados/' + selected.id + '/' + path, body);
      setSelected(null); setReporting(false); setReason(''); await load();
    });
  }
  const openCompose = () => {
    if (!user) { navigate('/access?returnTo=' + encodeURIComponent('/recados/' + username + '?compose=1')); return; }
    setSelected(null); setVisibility('private'); setComposing(true); setError('');
  };
  return <BubbleHUD mapNavigation>
    <main className="notes-page">
      <header className="notes-page__header">
        <Link to={'/profile/' + username}>← Voltar ao perfil</Link>
        <h1>Recados de @{username}</h1>
        {!ownWall && <button type="button" onClick={openCompose}>Deixar recado</button>}
      </header>
      {canModerate && <Link to="/recados-moderacao">Moderação de recados</Link>}
      {error && <p role="alert">{error}</p>}
      {composing && <form className="notes-compose" onSubmit={send}>
        <h2>Deixar recado</h2>
        <label htmlFor="note-text">Seu recado</label>
        <textarea id="note-text" required maxLength={500} value={text} onChange={e => setText(e.target.value)} />
        <label htmlFor="note-visibility">Visibilidade</label>
        <select id="note-visibility" value={visibility} onChange={e => setVisibility(e.target.value)}>
          <option value="private">Reservado</option><option value="public">Público</option>
        </select>
        <p>{visibility === 'private'
          ? 'Visível para você e a pessoa destinatária. A equipe com permissão específica pode acessar em caso de moderação ou segurança.'
          : 'Visível a todos no mural desta pessoa. A pessoa destinatária pode ocultá-lo.'}</p>
        <div><button type="submit" disabled={busy || !text.trim()}>Enviar recado</button>
          <button type="button" onClick={closeCompose}>Fechar</button></div>
      </form>}
      {selected && <section className="notes-focus" aria-label="Recado aberto" ref={focusRegion} tabIndex={-1}>
        <div className="notes-focus__bubble">
          <p>De @{selected.sender?.username}</p>
          <p className="notes-focus__text">{selected.text}</p>
          <time dateTime={selected.createdAt}>{new Date(selected.createdAt).toLocaleString('pt-BR')}</time>
          <small>{selected.visibility === 'private' ? 'Reservado' : 'Público'}</small>
          {selected.hiddenFromWall && <small>Removido do mural</small>}
        </div>
        {user && <div className="notes-focus__actions">
          {selected.sender?.username !== user.username && <Link to={'/recados/' + selected.sender?.username + '?compose=1'}>Retribuir</Link>}
          {selected.isSender && <button disabled={busy} onClick={() => mutate('sent', 'delete')}>Excluir enviado</button>}
          {selected.isRecipient && !selected.hiddenFromWall && <button disabled={busy} onClick={() => mutate('wall', 'delete')}>Remover do mural</button>}
          {selected.visibility === 'private' && !selected.hiddenFromWall && (selected.canConsent
            ? <button disabled={busy} onClick={() => mutate('publication-consent')}>Concordar em publicar</button>
            : selected.publicationRequested ? <span>Publicação solicitada</span>
            : <button disabled={busy} onClick={() => mutate('publication-request')}>Solicitar e concordar em publicar</button>)}
          <button onClick={() => setReporting(!reporting)}>Denunciar</button>
        </div>}
        {reporting && <form onSubmit={e => { e.preventDefault(); mutate('report', 'post', { reason }); }}>
          <label htmlFor="note-report">Motivo da denúncia</label>
          <input id="note-report" required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
          <button disabled={busy} type="submit">Enviar denúncia</button>
        </form>}
        <button type="button" onClick={() => {
          setSelected(null); setReporting(false); setError('');
          requestAnimationFrame(() => noteTrigger.current?.focus());
        }}>Fechar recado</button>
      </section>}
      {status === 'loading' && <p role="status">Carregando recados…</p>}
      {status === 'error' && <p role="alert">Não foi possível carregar. <button onClick={() => load()}>Tentar novamente</button></p>}
      {status === 'ready' && !notes.length && <p>Nenhum recado disponível neste mural.</p>}
      <div className="notes-constellation">
        {notes.map((note, index) => <button className="notes-orb" key={note.id} style={{ '--note-index': index % 5 }}
          onClick={event => { noteTrigger.current = event.currentTarget; setSelected(note); setComposing(false); setReporting(false); setError(''); }}>
          <strong>@{note.sender?.username}</strong><span>{note.text}</span>
          {note.visibility === 'private' && <small>Reservado</small>}
        </button>)}
      </div>
      {next && <button onClick={() => load(next)}>Carregar mais</button>}
    </main>
  </BubbleHUD>;
}
