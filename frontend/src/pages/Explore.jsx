import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Heart, MessageCircle, RefreshCw, Search, TrendingUp, Wind, X } from 'lucide-react';
import { motion } from 'framer-motion';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import { classifyBubbleCategory } from '../utils/bubbleCategories';
import { buildUnifiedSearchResults, getExploreTopFive } from '../utils/exploreSearch';
import { useTrendingBubbles } from './Trending';

const DEBOUNCE_DELAY = 400;
const EMPTY = [];

function BubbleCard({ bubble, rank, featured = false, returnPath }) {
  const navigate = useNavigate();
  const category = classifyBubbleCategory(bubble);
  const title = bubble.title?.trim() || bubble.subject?.trim() || category.label;
  const excerpt = bubble.content?.trim() || 'Uma conversa da comunidade.';
  const likes = bubble.likesCount ?? bubble.likes?.length ?? 0;
  const comments = bubble.commentsCount ?? bubble.comments?.length ?? 0;
  const sopros = bubble.soprosCount ?? bubble.sopros?.length ?? 0;

  return (
    <motion.article
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className={`explore-bubble-card${featured ? ' explore-bubble-card--featured' : ''}${rank ? ' explore-bubble-card--trending' : ''}`}
    >
      <Link
        to={`/bubble/${bubble._id}`}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigate(`/bubble/${bubble._id}`, {
            state: { fromExplore: { path: returnPath, scrollY: window.scrollY } },
          });
        }}
        className="explore-bubble-card__link"
        aria-label={`${rank ? `Em alta, posição ${rank}. ` : ''}Abrir conversa: ${title}`}
      >
        <div className="explore-bubble-card__meta">
          <span>{bubble.subject?.trim() || category.label}</span>
          {rank && <span className="explore-type-pill explore-type-pill--trend"><TrendingUp size={12} aria-hidden="true" /> Em alta · #{rank}</span>}
          {!rank && <span className="explore-type-pill">Bolha</span>}
        </div>
        {bubble.mediaUrl && <img className="explore-bubble-card__image" src={bubble.mediaUrl} alt="" loading="lazy" />}
        <h2>{title}</h2>
        <p>{excerpt}</p>
        <div className="explore-bubble-card__footer">
          <span>@{bubble.author?.username || 'anonimo'}</span>
          <span aria-label={`${likes} curtidas, ${comments} comentários e ${sopros} sopros`}>
            <Heart size={13} aria-hidden="true" /> {likes}
            <MessageCircle size={13} aria-hidden="true" /> {comments}
            <Wind size={13} aria-hidden="true" /> {sopros}
          </span>
          <span className="explore-bubble-card__open">Abrir <ArrowUpRight size={14} aria-hidden="true" /></span>
        </div>
      </Link>
    </motion.article>
  );
}

function ExploreEmpty({ query, onClear }) {
  return (
    <div className="explore-unified-empty" role="status">
      <span className="explore-unified-empty__orb" aria-hidden="true"><Search size={19} /></span>
      <h2>{query ? 'Nenhum resultado encontrado' : 'Ainda não há conversas em alta'}</h2>
      <p>{query ? 'Tente buscar por outro nome, conversa ou tema.' : 'As conversas mais ativas aparecem aqui quando ganham participação.'}</p>
      {query && <button type="button" onClick={onClear}>Limpar busca</button>}
    </div>
  );
}

function SearchResult({ result, returnPath, rank }) {
  if (result.type === 'person') {
    return (
      <Link
        className="explore-search-result explore-search-result--person"
        to={`/profile/${encodeURIComponent(result.username)}`}
        state={{ fromExplore: { path: returnPath, scrollY: window.scrollY } }}
        aria-label={`Pessoa: abrir perfil de @${result.username}`}
      >
        {result.avatarUrl
          ? <img src={result.avatarUrl} alt="" />
          : <span className="explore-search-result__avatar" aria-hidden="true">{result.username.slice(0, 1).toUpperCase()}</span>}
        <span className="explore-search-result__copy"><small>Pessoa</small><strong>@{result.username}</strong></span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </Link>
    );
  }

  if (result.type === 'topic') {
    return (
      <button
        type="button"
        className="explore-search-result explore-search-result--topic"
        onClick={result.onSelect}
        aria-label={`Tema: ver bolhas de ${result.subject}`}
      >
        <span className="explore-search-result__topic-mark" aria-hidden="true">#</span>
        <span className="explore-search-result__copy"><small>Tema</small><strong>{result.subject}</strong></span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </button>
    );
  }

  return <BubbleCard bubble={result.bubble} rank={rank} returnPath={returnPath} />;
}

export default function Explore() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const initialSearch = searchParams.toString();
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get('q') || '');
  const [selectedTheme, setSelectedTheme] = useState(searchParams.get('theme') || '');
  const inputRef = useRef(null);
  const featureRef = useRef(null);
  const lastFocusRequest = useRef('');
  const focusTrending = searchParams.get('focus') === 'trending' || searchParams.get('tab') === 'trending';

  useEffect(() => {
    const params = new URLSearchParams(initialSearch);
    const nextQuery = params.get('q') || '';
    const nextTheme = params.get('theme') || '';
    setQuery(nextQuery);
    setDebouncedQuery(nextQuery);
    setSelectedTheme(nextTheme);
  }, [initialSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        if (query.trim()) next.set('q', query.trim());
        else next.delete('q');
        next.delete('theme');
        return next;
      }, { replace: true });
    }, DEBOUNCE_DELAY);
    return () => clearTimeout(timer);
  }, [query, setSearchParams]);

  const searchTerm = debouncedQuery.trim();
  const bubbles = useQuery({
    queryKey: ['explore-unified-bubbles', searchTerm, selectedTheme],
    queryFn: async () => {
      const params = selectedTheme
        ? { page: 1, limit: 30, subject: selectedTheme }
        : { page: 1, limit: 30, q: searchTerm || undefined };
      const response = await api.get('/bubbles', { params });
      return response.data.bubbles || EMPTY;
    },
    staleTime: 20_000,
  });
  const people = useQuery({
    queryKey: ['explore-public-people', searchTerm],
    enabled: Boolean(searchTerm) && !selectedTheme,
    queryFn: async () => {
      const response = await api.get('/users/search', { params: { q: searchTerm } });
      return response.data.users || EMPTY;
    },
    staleTime: 20_000,
  });
  const trending = useTrendingBubbles(true);
  const bubbleResults = bubbles.data || EMPTY;
  const personResults = people.data || EMPTY;
  const results = useMemo(() => [
    ...buildUnifiedSearchResults({ people: personResults, bubbles: selectedTheme ? EMPTY : bubbleResults, query: searchTerm }),
  ], [personResults, bubbleResults, searchTerm, selectedTheme]);
  const { topFive, rankById, remaining: remainingTrending } = useMemo(
    () => getExploreTopFive(trending.bubbles, searchTerm || selectedTheme ? bubbleResults : EMPTY),
    [trending.bubbles, bubbleResults, searchTerm, selectedTheme]
  );
  const partialSearchError = searchTerm && (bubbles.isError || people.isError) && !(bubbles.isError && people.isError);
  const returnPath = `${location.pathname}${location.search}`;

  useEffect(() => {
    const restoreY = location.state?.restoreExploreScrollY;
    if (Number.isFinite(restoreY)) requestAnimationFrame(() => window.scrollTo({ top: restoreY, behavior: 'instant' }));
  }, [location.state]);

  useEffect(() => {
    const requestKey = `${focusTrending}:${topFive[0]?._id || ''}`;
    if (!focusTrending || !topFive.length || trending.loading || requestKey === lastFocusRequest.current) return;
    lastFocusRequest.current = requestKey;
    requestAnimationFrame(() => featureRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }, [focusTrending, topFive, trending.loading]);

  const clearSearch = () => {
    setQuery('');
    setDebouncedQuery('');
    setSelectedTheme('');
    setSearchParams({}, { replace: true });
    inputRef.current?.focus();
  };
  const selectTheme = (subject) => {
    setSelectedTheme(subject);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('theme', subject);
      return next;
    });
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  };
  const refresh = async () => {
    const requests = [trending.refresh()];
    if (searchTerm || selectedTheme) requests.push(bubbles.refetch());
    if (searchTerm && !selectedTheme) requests.push(people.refetch());
    await Promise.all(requests);
  };
  const searchResultsLoading = Boolean(searchTerm) && (bubbles.isPending || people.isPending);
  const topicBubbles = selectedTheme ? bubbleResults : EMPTY;

  return (
    <BubbleHUD>
      <main className="explore-constellation-page explore-unified-page">
        <header className="explore-constellation-heading">
          <div className="explore-constellation-heading__mark" aria-hidden="true"><span /></div>
          <div>
            <p className="explore-constellation-eyebrow">PONTOS DE CONVERSA</p>
            <h1>Explorar</h1>
            <p className="explore-constellation-subtitle">Encontre pessoas, conversas e assuntos em movimento.</p>
          </div>
          <button type="button" onClick={refresh} disabled={trending.refreshing || bubbles.isFetching || people.isFetching} className="constellation-refresh" aria-label="Atualizar Explorar">
            <RefreshCw size={15} className={trending.refreshing || bubbles.isFetching || people.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
            <span>Atualizar</span>
          </button>
        </header>

        <form role="search" aria-label="Buscar pessoas, bolhas ou temas" onSubmit={(event) => event.preventDefault()} className="constellation-search">
          <Search size={18} className="shrink-0 text-[#a7c8b7]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value.slice(0, 80)); setSelectedTheme(''); }}
            placeholder="Buscar pessoas, bolhas ou temas"
            aria-label="Buscar pessoas, bolhas ou temas"
            autoComplete="off"
          />
          {query && <button type="button" onClick={clearSearch} aria-label="Limpar busca"><X size={16} /></button>}
        </form>
        <p className="constellation-search-note">Uma busca só para encontrar pessoas, conversas ativas e temas.</p>

        {partialSearchError && <p className="constellation-partial-error" role="status">Parte da busca não pôde ser carregada. Os resultados disponíveis continuam visíveis.</p>}

        {selectedTheme ? (
          <section className="explore-topic-results" aria-label={`Bolhas do tema ${selectedTheme}`}>
            <div className="explore-section-heading">
              <div><span className="explore-result-type">Tema</span><h2>{selectedTheme}</h2></div>
              <button type="button" onClick={() => { setSelectedTheme(''); setSearchParams((previous) => { const next = new URLSearchParams(previous); next.delete('theme'); return next; }); }}>Voltar aos resultados</button>
            </div>
            {bubbles.isPending ? <p role="status">Carregando bolhas ativas…</p>
              : bubbles.isError ? <p role="alert">Não foi possível carregar as bolhas deste tema.</p>
                  : topicBubbles.length ? <div className="explore-topic-grid">{topicBubbles.map((bubble) => <BubbleCard key={bubble._id} bubble={bubble} rank={rankById.get(String(bubble._id))} returnPath={returnPath} />)}</div>
                  : <ExploreEmpty query={selectedTheme} onClear={() => setSelectedTheme('')} />}
          </section>
        ) : searchTerm ? (
          <section className="explore-search-results" aria-label="Resultados da busca">
            <div className="explore-section-heading"><div><span className="explore-result-type">Busca</span><h2>Resultados para “{searchTerm}”</h2></div><span>{results.length} encontrados</span></div>
            {searchResultsLoading ? <div className="constellation-loading" role="status" aria-label="Buscando resultados"><div className="constellation-loading__feature" /></div>
              : results.length ? <div className="explore-search-grid">{results.map((result) => {
                const rank = result.type === 'bubble' ? rankById.get(String(result.bubble._id)) : null;
                const key = result.type === 'person' ? `person:${result.username}` : result.type === 'topic' ? `topic:${result.subject}` : `bubble:${result.bubble._id}`;
                return <SearchResult key={key} result={{ ...result, onSelect: () => selectTheme(result.subject) }} rank={rank} returnPath={returnPath} />;
              })}</div>
                : !people.isError && !bubbles.isError ? <ExploreEmpty query={searchTerm} onClear={clearSearch} />
                  : <p role="alert">Não foi possível concluir a busca. Tente novamente.</p>}
          </section>
        ) : null}

        {!trending.error && (topFive.length > 0 || trending.loading) && (
          <section className={`explore-top-five${searchTerm || selectedTheme ? ' explore-top-five--compact' : ''}`} aria-label="As cinco bolhas em alta da Bolha">
            <div className="explore-section-heading">
              <div><span className="explore-result-type explore-result-type--trend"><TrendingUp size={12} aria-hidden="true" /> Em alta</span><h2>5 bolhas em alta</h2></div>
              {(searchTerm || selectedTheme) && <span>Ranking geral da Bolha</span>}
            </div>
            {trending.loading ? <div className="constellation-loading" role="status" aria-label="Carregando ranking"><div className="constellation-loading__feature" /><div className="constellation-loading__side"><span /><span /></div></div>
              : (searchTerm || selectedTheme) ? (remainingTrending.length ? <ol className="explore-top-five__compact-list">{remainingTrending.map((bubble) => <li key={bubble._id}><BubbleCard bubble={bubble} rank={rankById.get(String(bubble._id))} returnPath={returnPath} /></li>)}</ol> : <p className="explore-top-five__note">As bolhas em alta já aparecem entre os resultados acima.</p>)
                : <div className="explore-top-five__layout">
                  <div ref={featureRef}><BubbleCard bubble={topFive[0]} rank={1} featured returnPath={returnPath} /></div>
                  {topFive.length > 1 && <ol>{topFive.slice(1).map((bubble, index) => <li key={bubble._id}><BubbleCard bubble={bubble} rank={index + 2} returnPath={returnPath} /></li>)}</ol>}
                </div>}
          </section>
        )}
        {trending.error && <p className="constellation-partial-error" role="status">Não foi possível atualizar o ranking em alta agora.</p>}
        {!searchTerm && !selectedTheme && !trending.loading && !trending.error && topFive.length === 0 && (
          <ExploreEmpty query="" onClear={clearSearch} />
        )}
      </main>
    </BubbleHUD>
  );
}
