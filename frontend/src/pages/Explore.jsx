// Página de busca e descoberta de conversas.
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Heart, MessageCircle, Search, Wind, X } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';

const DEBOUNCE_DELAY = 500;

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
};

function ExploreResultCard({ bubble }) {
  const [imageFailed, setImageFailed] = useState(false);
  const subject = bubble.subject?.trim()
    || bubble.categoryLabel
    || (typeof bubble.category === 'string' ? bubble.category : bubble.category?.label)
    || 'Geral';
  const title = bubble.title?.trim() || subject;
  const content = bubble.content?.trim() || 'Uma conversa da comunidade.';
  const comments = bubble.commentsCount ?? bubble.comments?.length ?? 0;
  const likes = bubble.likesCount ?? bubble.likes?.length ?? 0;
  const sopros = bubble.soprosCount ?? bubble.sopros?.length ?? 0;

  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="min-w-0"
    >
      <Link
        to={`/bubble/${bubble._id}`}
        aria-label={`Abrir conversa: ${title}`}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#2e3a33] bg-[#151e19] transition-colors hover:border-[#789985]/55 hover:bg-[#19231d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a7c8b7]"
      >
        {bubble.mediaUrl && !imageFailed && (
          <img
            src={bubble.mediaUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
            className="h-36 w-full bg-[#101715] object-cover sm:h-40"
          />
        )}
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <span className="max-w-[70%] truncate rounded-full border border-[#91b49d]/15 bg-[#91b49d]/[0.06] px-2.5 py-1 text-[10px] font-semibold text-[#a9c4b0]">
              {subject}
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-[#75847b]">
              {bubble.hasLeaked && <span className="rounded-full bg-amber-300/10 px-2 py-1 font-semibold text-amber-200">Vazou</span>}
              {formatDate(bubble.createdAt)}
            </span>
          </div>

          <h2 className="mt-3 line-clamp-1 text-base font-bold text-[#e7eee8] transition-colors group-hover:text-white">
            {title}
          </h2>
          <p className="mt-2 line-clamp-3 min-h-[4.25rem] break-words text-sm leading-6 text-[#a3b1a8]">
            {content}
          </p>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#2e3a33] pt-3">
            <span className="min-w-0 truncate text-xs text-[#89978e]">
              {bubble.author?.username ? `@${bubble.author.username}` : 'Pessoa anônima'}
            </span>
            <span className="flex shrink-0 items-center gap-3 text-[11px] text-[#89978e]">
              <span className="inline-flex items-center gap-1" aria-label={`${likes} curtidas`}><Heart size={13} aria-hidden="true" /> {likes}</span>
              <span className="inline-flex items-center gap-1" aria-label={`${comments} comentários`}><MessageCircle size={13} aria-hidden="true" /> {comments}</span>
              <span className="inline-flex items-center gap-1" aria-label={`${sopros} sopros`}><Wind size={13} aria-hidden="true" /> {sopros}</span>
            </span>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#a9c4b0] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            Abrir conversa <ArrowUpRight size={14} aria-hidden="true" />
          </span>
        </div>
      </Link>
    </motion.article>
  );
}

export default function Explore() {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const debounceTimer = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => setDebouncedQuery(query), DEBOUNCE_DELAY);
    return () => clearTimeout(debounceTimer.current);
  }, [query]);

  const normalizedQuery = debouncedQuery.trim();
  const {
    data,
    isPending: loading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['explore', normalizedQuery],
    queryFn: async ({ pageParam = 1 }) => {
      const response = await api.get('/bubbles', {
        params: { page: pageParam, limit: 30, q: normalizedQuery || undefined },
      });
      return response.data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (
      lastPage.pagination?.hasMore ? lastPage.pagination.page + 1 : undefined
    ),
    staleTime: 30_000,
  });

  const bubbles = data?.pages.flatMap((page) => page.bubbles || []) || [];
  const error = isError ? 'Não foi possível carregar as conversas.' : '';
  const currentViewState = loading ? 'loading' : error ? 'error' : bubbles.length === 0 ? 'empty' : 'results';

  const clearSearch = () => {
    setQuery('');
    setDebouncedQuery('');
    inputRef.current?.focus();
  };

  const handleSearchSubmit = (event) => event.preventDefault();

  return (
    <BubbleHUD>
      <main className="mx-auto w-full max-w-5xl space-y-6 pb-12">
        <header className="flex items-center gap-3 px-1 pt-1">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#91b49d]/20 bg-[#91b49d]/10 text-[#a7c8b7]">
            <Search size={19} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#edf2ed]">Explorar</h1>
            <p className="mt-0.5 text-sm text-[#89978e]">Encontre conversas pelo tema, texto ou pessoa.</p>
          </div>
        </header>

        <form role="search" aria-label="Pesquisar conversas" onSubmit={handleSearchSubmit} className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#314138] bg-[#151e19] px-4 transition-colors focus-within:border-[#789985]/70">
          <Search size={18} className="shrink-0 text-[#91b49d]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value.slice(0, 100))}
            placeholder="Pesquisar assunto, conversa ou @perfil"
            aria-label="Pesquisar assunto, conversa ou perfil"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-[#edf2ed] outline-none placeholder:text-[#75847b]"
          />
          {query && (
            <button type="button" onClick={clearSearch} aria-label="Limpar pesquisa" title="Limpar pesquisa" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#89978e] transition hover:bg-white/5 hover:text-white">
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </form>

        <section aria-live="polite" aria-busy={loading || isFetchingNextPage}>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#dce6dd]">
              {normalizedQuery ? `Resultados para “${normalizedQuery}”` : 'Conversas para descobrir'}
            </h2>
            {currentViewState === 'results' && <span className="text-xs text-[#75847b]">{bubbles.length} {bubbles.length === 1 ? 'conversa' : 'conversas'}</span>}
          </div>

          <AnimatePresence mode="wait">
            {currentViewState === 'loading' && (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid gap-3 sm:grid-cols-2">
                {[0, 1, 2, 3].map((item) => <div key={item} className="h-48 animate-pulse rounded-2xl border border-[#2e3a33] bg-[#151e19]" />)}
              </motion.div>
            )}

            {currentViewState === 'error' && (
              <motion.div key="error" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl border border-rose-400/20 bg-[#151e19] p-8 text-center">
                <p role="alert" className="text-sm text-rose-200">{error}</p>
                <button type="button" onClick={() => refetch()} className="mt-4 min-h-10 rounded-full border border-[#43564a] px-4 text-sm font-semibold text-[#dce6dd] transition hover:bg-[#202c25]">Tentar novamente</button>
              </motion.div>
            )}

            {currentViewState === 'empty' && (
              <motion.div key="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl border border-[#2e3a33] bg-[#151e19] px-5 py-12 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#91b49d]/10 text-[#a7c8b7]"><MessageCircle size={22} aria-hidden="true" /></div>
                <h3 className="mt-4 font-semibold text-[#e7eee8]">{normalizedQuery ? 'Nenhuma conversa encontrada' : 'Ainda não há conversas para explorar'}</h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#89978e]">
                  {normalizedQuery ? 'Tente outra palavra ou procure por um perfil.' : 'Quando novas ideias forem publicadas, você poderá descobri-las por aqui.'}
                </p>
                {normalizedQuery && <button type="button" onClick={clearSearch} className="mt-4 text-sm font-semibold text-[#a9c4b0] hover:text-[#c3d7c8]">Limpar pesquisa</button>}
              </motion.div>
            )}

            {currentViewState === 'results' && (
              <motion.div key={`results-${normalizedQuery}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-3 sm:grid-cols-2">
                {bubbles.map((bubble) => <ExploreResultCard key={bubble._id} bubble={bubble} />)}
              </motion.div>
            )}
          </AnimatePresence>

          {currentViewState === 'results' && hasNextPage && (
            <button
              type="button"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="mt-5 min-h-11 w-full rounded-xl border border-[#43564a] bg-[#151e19] px-4 text-sm font-semibold text-[#c3cec5] transition hover:bg-[#202c25] disabled:cursor-wait disabled:opacity-60"
            >
              {isFetchingNextPage ? 'Carregando conversas...' : 'Carregar mais conversas'}
            </button>
          )}
        </section>
      </main>
    </BubbleHUD>
  );
}
