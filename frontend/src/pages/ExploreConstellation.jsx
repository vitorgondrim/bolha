import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, MessageCircle, Search, Tag, UserRound, X } from 'lucide-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import BubbleHUD from '../components/BubbleHUD';
import ExploreMapStage from '../components/ExploreMapStage';
import api from '../services/api';
import useAuth from '../hooks/useAuth';
import { accessLocation } from '../utils/accessDestination';
import { useLiveBubbles } from '../hooks/useLiveBubbles';
import '../styles/explore-constellation.css';

const icons = { person: UserRound, bubble: MessageCircle, theme: Tag, text: Search };
const labels = { person: 'Pessoa', bubble: 'Publicação', theme: 'Tema', text: 'Assunto' };

function interleave(data, term, scope) {
  if (!data) return [];
  const groups = [
    (data.people || []).map(item => ({ type: 'person', ...item })),
    (data.bubbles || []).map(item => ({ type: 'bubble', ...item })),
    (data.themes || []).map(name => ({ type: 'theme', name })),
  ];
  const items = [];
  for (let i = 0; i < Math.max(...groups.map(group => group.length)); i++) {
    for (const group of groups) if (group[i]) items.push(group[i]);
  }
  if (!scope && data.bubbles?.length && !data.themes?.some(name => name.toLocaleLowerCase() === term.toLocaleLowerCase())) {
    items.push({ type: 'text', name: term });
  }
  return items;
}

function ResultOrb({ item, onSelect }) {
  const Icon = icons[item.type];
  const [avatarFailed, setAvatarFailed] = useState(false);
  const name = item.type === 'person' ? '@' + item.username : item.type === 'bubble' ? item.title : item.name;
  return <button type="button" className={'constellation-orb constellation-orb--' + item.type}
    onClick={() => onSelect(item)} aria-label={labels[item.type] + ': ' + name}>
    {item.type === 'bubble' && item.mediaUrl && <img className="constellation-orb__background" src={item.mediaUrl} alt="" loading="lazy" />}
    <span className="constellation-orb__content">
      {item.type === 'person' && item.avatarUrl && !avatarFailed
        ? <img className="constellation-orb__avatar" src={item.avatarUrl} alt="" onError={() => setAvatarFailed(true)} />
        : <Icon size={17} aria-hidden="true" />}
      <small>{labels[item.type]}</small>
      <strong>{name}</strong>
      {item.type === 'bubble' && <><span className="constellation-orb__subject">{item.subject}</span><span className="constellation-orb__preview">{item.preview}</span></>}
      {item.type === 'text' && <span className="constellation-orb__preview">Buscar no texto</span>}
    </span>
  </button>;
}

export default function ExploreConstellation() {
  const { signed, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const cameraRef = useRef({ x: 0, y: 0 });
  const [query, setQuery] = useState(params.get('q') || '');
  const [term, setTerm] = useState(query.trim());
  const theme = params.get('theme') || '';
  const scope = theme ? 'theme' : params.get('scope') === 'text' ? 'text' : '';
  const urlQuery = params.get('q') || '';
  useEffect(() => { setQuery(urlQuery); }, [urlQuery]);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const search = useInfiniteQuery({
    queryKey: ['constellation', user?.id, term, theme, scope],
    enabled: signed && term.length >= 1,
    initialPageParam: 1,
    queryFn: async ({ signal, pageParam }) => (await api.get('/bubbles/explore-search', {
      signal, params: { q: term, page: pageParam, ...(theme ? { theme } : {}), ...(scope === 'text' ? { scope } : {}) },
    })).data,
    getNextPageParam: (last, pages) => last.hasMore ? pages.length + 1 : undefined,
    staleTime: 20000,
  });
  const cachedResults = useMemo(() => {
    if (!signed || !search.data) return [];
    return search.data.pages.flatMap((page, index) => interleave(page, term, scope)
      .filter(item => index === 0 || item.type !== 'text'));
  }, [signed, search.data, term, scope]);
  const results = useLiveBubbles(cachedResults);
  const changeQuery = value => {
    setQuery(value);
    const next = new URLSearchParams();
    if (value) next.set('q', value);
    setParams(next, { replace: true });
  };
  const select = item => {
    const path = location.pathname + location.search;
    try { sessionStorage.setItem('bolha:explore-camera:' + path, JSON.stringify(cameraRef.current)); } catch { /* Storage may be unavailable. */ }
    if (item.type === 'theme' || item.type === 'text') {
      try { sessionStorage.setItem('bolha:explore-position:' + path, String(window.scrollY)); } catch { /* Storage may be unavailable. */ }
      const next = new URLSearchParams(params);
      next.set('q', term);
      next.delete('theme'); next.delete('scope');
      if (item.type === 'theme') next.set('theme', item.name);
      else next.set('scope', 'text');
      navigate('/explore?' + next.toString());
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    try { sessionStorage.setItem('bolha:explore-position:' + path, String(window.scrollY)); } catch { /* Storage may be unavailable. */ }
    if (item.type === 'person') navigate('/profile/' + encodeURIComponent(item.username), { state: { fromExplore: path } });
    else navigate('/bubble/' + item._id, { state: { backgroundLocation: location, fromExplore: path } });
  };
  useEffect(() => {
    const path = location.pathname + location.search;
    try {
      const key = 'bolha:explore-position:' + path;
      const stored = sessionStorage.getItem(key);
      if (stored !== null) {
        sessionStorage.removeItem(key);
        requestAnimationFrame(() => window.scrollTo({ top: Number(stored), behavior: 'instant' }));
      }
    } catch { /* Storage may be unavailable. */ }
  }, [location.key, location.pathname, location.search]);
  const map = () => navigate('/feed');
  const initial = term.length < 1;
  return <BubbleHUD mapNavigation>
    <section className="constellation-page">
      <header className="constellation-header">
        <button type="button" onClick={() => window.history.state?.idx > 0 ? navigate(-1) : map()}><ArrowLeft size={18} aria-hidden="true" /> Voltar</button>
        <h1>Explorar</h1>
      </header>
      <ExploreMapStage items={initial ? [] : results} active={!initial} cameraRef={cameraRef}
        restoreKey={location.pathname + location.search} resetKey={term + '|' + theme + '|' + scope}
        renderOrb={item => <ResultOrb item={item} onSelect={select} />}>
        <div className="constellation-core">
          <Search size={23} aria-hidden="true" />
          <label className="sr-only" htmlFor="constellation-query">Buscar pessoas, bolhas ou temas</label>
          <input id="constellation-query" ref={inputRef} type="search" maxLength={80} value={query}
            placeholder="O que explorar?" onChange={event => changeQuery(event.target.value)} autoComplete="off" />
          {query ? <button type="button" className="constellation-clear" onClick={() => { changeQuery(''); inputRef.current?.focus(); }} aria-label="Limpar busca"><X size={16} /></button>
            : <small>Pessoas, bolhas e temas</small>}
        </div>
      </ExploreMapStage>
      <div className="explore-map-status" data-explore-ui>
      <div className="constellation-status" role="status" aria-live="polite">
        {!signed ? 'Entre ou crie uma conta para buscar pessoas, bolhas e temas.' : initial ? '' :
          search.isPending ? 'Buscando…' : search.isError ? 'Não foi possível carregar a busca.' :
            !results.length ? 'Nenhum resultado. Tente outro termo.' : theme ? 'Tema selecionado · ' + theme : scope === 'text' ? 'Busca no texto · ' + term : ''}
      </div>
      {!signed && <button className="constellation-more" type="button" onClick={() => navigate(accessLocation(location))}>Entrar para buscar</button>}
      {signed && search.isError && !initial && <button className="constellation-more" type="button" onClick={() => search.refetch()}>Tentar novamente</button>}
      {signed && !initial && search.hasNextPage && <button type="button" className="constellation-more" disabled={search.isFetchingNextPage}
        onClick={() => search.fetchNextPage()}>{search.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}</button>}
      </div>
    </section>
  </BubbleHUD>;
}
