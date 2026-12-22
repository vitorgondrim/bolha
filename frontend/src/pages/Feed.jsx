import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { LocateFixed, MessageCircle, Search, X } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import { useBubbles } from '../hooks/useBubbles';
import { getMobileMapCamera, layoutFeedBubbles, selectFeedBubbles } from '../utils/feedLayout';
import api from '../services/api';
import CreateBubblePage from './CreateBubblePage';
import useAuth from '../hooks/useAuth';
import { accessLocation } from '../utils/accessDestination';
import TimeContext from '../contexts/TimeContextValue';
import { getBubbleLife } from '../utils/bubbleLife';

const CATEGORY_COLORS = {
  sports: '#63c9aa', technology: '#78a7ff', science: '#b39aff', food: '#f0b77e',
  nature: '#9ecb7b', culture: '#eb94bf', society: '#81c3d1', 'open-conversation': '#c0a3ee',
};

// Keep familiar category names short inside the map; the full label remains
// available on focus, to assistive technology and in the conversation.
const MAP_CATEGORY_LABELS = {
  sports: 'Esportes', technology: 'Tecnologia', science: 'Ciência',
  food: 'Comida', nature: 'Natureza', culture: 'Cultura',
  society: 'Sociedade', 'open-conversation': 'Conversas',
};

const getMapCategoryLabel = (category) => {
  if (MAP_CATEGORY_LABELS[category.id]) return MAP_CATEGORY_LABELS[category.id];
  const characters = Array.from(category.label);
  return characters.length > 15 ? `${characters.slice(0, 14).join('').trimEnd()}…` : category.label;
};

const flattenConversations = (roots) => {
  const conversations = new Map();
  roots.forEach((root) => {
    if (!root?._id || root.diedAt) return;
    conversations.set(String(root._id), root);
    (root.children || []).forEach((child) => {
      if (!child?._id || child.diedAt) return;
      conversations.set(String(child._id), {
        ...child,
        parentBubble: child.parentBubble || root._id,
        topicGroupId: child.topicGroupId || root.topicGroupId || root._id,
      });
    });
  });
  return [...conversations.values()];
};

function BubbleLifeRing({ expiresAt, descriptionId, showOnTouch }) {
  const { timeNow } = useContext(TimeContext);
  const life = getBubbleLife(expiresAt, timeNow);
  return (
    <>
      {life && (
        <svg className="feed-life-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="49" pathLength="100" strokeDasharray={`${life.fraction * 100} 100`}
            vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span id={descriptionId} className={`feed-life-label${showOnTouch ? ' feed-life-label--touch' : ''}`}>
        {life ? `Vida: ${life.short}` : 'Tempo de vida indisponível'}
      </span>
    </>
  );
}

function FloatingBubble({ node, index, reducedMotion, onOpen }) {
  const [imageError, setImageError] = useState(false);
  const lifeDescriptionId = useId();
  const categoryDescriptionId = useId();
  const bubble = node.bubble;
  const title = (bubble.title || bubble.content || 'Conversa sem título').trim();
  const color = CATEGORY_COLORS[node.category.id] || '#9db4c0';
  const fontSize = Math.max(13, Math.min(17, node.size * 0.095));
  const categoryLabel = getMapCategoryLabel(node.category);
  return (
    <motion.button
      type="button"
      aria-label={`Abrir conversa: ${title}`}
      aria-describedby={`${categoryDescriptionId} ${lifeDescriptionId}`}
      data-feed-bubble="true"
      onClick={() => onOpen(node.id)}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.82 }}
      animate={{ opacity: 1, scale: 1, x: node.x - node.size / 2, y: node.y - node.size / 2 }}
      exit={{ opacity: 0, scale: 0.82 }}
      transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 100, damping: 19, delay: Math.min(index * 0.018, 0.25) }}
      className="feed-conversation-bubble absolute z-10 flex flex-col items-center justify-center overflow-hidden rounded-full border text-center text-white outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      style={{
        width: node.size, height: node.size, borderColor: `${color}80`, fontSize,
        background: imageError || !bubble.mediaUrl ? `radial-gradient(ellipse at 31% 17%, #d6ffed26, transparent 34%), radial-gradient(circle at 65% 90%, ${color}20, transparent 60%), #14241fe8` : '#14241f',
        boxShadow: `inset 0 2px 5px #e6fff22e, inset 0 -12px 24px #071a1566, 0 6px 22px ${color}20`,
        touchAction: 'manipulation',
      }}
      whileHover={reducedMotion ? undefined : { scale: 1.035 }}
      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
    >
      {bubble.mediaUrl && !imageError && (
        <img
          src={bubble.mediaUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          onError={() => setImageError(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-75"
        />
      )}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/30 via-slate-950/60 to-slate-950/95" />
      <span aria-hidden="true" className="feed-conversation-bubble__glint" />
      <BubbleLifeRing expiresAt={bubble.expiresAt} descriptionId={lifeDescriptionId} showOnTouch={node.size >= 110} />
      <span id={categoryDescriptionId} className="sr-only">{node.category.label}</span>
      <motion.span
        className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-1 px-[12%] py-3"
        animate={reducedMotion ? undefined : { y: [0, -3, 0] }}
        transition={{ duration: 6 + (index % 5) * 0.65, delay: (index % 6) * 0.25, repeat: Infinity, ease: 'easeInOut' }}
      >
        {node.size >= 110 && <span className="feed-bubble-category">{categoryLabel}</span>}
        <span className="feed-bubble-title line-clamp-3 break-words">{title}</span>
        <span className="feed-bubble-comments flex items-center gap-1">
          <MessageCircle size={11} aria-hidden="true" />
          {bubble.commentsCount ?? bubble.comments?.length ?? 0}
        </span>
        {node.isLeaked && <span className="rounded-full bg-amber-300/15 px-2 py-0.5 text-[0.67em] font-bold text-amber-200">↗ Vazou para outros temas</span>}
      </motion.span>
      <span className="feed-bubble-full-label" aria-hidden="true">
        <strong>{title}</strong><span>{node.category.label}</span>
      </span>
    </motion.button>
  );
}

export default function Feed() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signed, user } = useAuth();
  const [searchParams] = useSearchParams();
  const createOpen = searchParams.get('panel') === 'create';
  const reducedMotion = useReducedMotion();
  const stageRef = useRef(null);
  const pointerRef = useRef(null);
  const draggedRef = useRef(false);
  const cameraRef = useRef({ x: 0, y: 0 });
  const centeredViewportRef = useRef('');
  const topicInputRef = useRef(null);
  const searchToggleRef = useRef(null);
  const [compactSearchOpen, setCompactSearchOpen] = useState(false);
  const [mapPulse, setMapPulse] = useState(0);

  const toggleCompactSearch = () => {
    if (compactSearchOpen) {
      setCompactSearchOpen(false);
      setBubbleQuery('');
      requestAnimationFrame(() => searchToggleRef.current?.focus());
    } else {
      flushSync(() => setCompactSearchOpen(true));
      topicInputRef.current?.focus();
    }
  };
  useEffect(() => {
    if (!compactSearchOpen) return undefined;
    const timer = window.setTimeout(() => {
      if (document.activeElement === searchToggleRef.current) topicInputRef.current?.focus();
    }, 280);
    return () => window.clearTimeout(timer);
  }, [compactSearchOpen]);
  const [bubbleQuery, setBubbleQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchRetryKey, setSearchRetryKey] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(24);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth || 1280, height: window.innerHeight || 720 }));
  const { bubbles: rootBubbles, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } = useBubbles({
    autoLoad: false, publicView: !signed, viewerId: user?.id,
  });

  useEffect(() => {
    if (createOpen && !signed) navigate(accessLocation(location), { replace: true });
  }, [createOpen, signed, location, navigate]);

  useEffect(() => {
    document.body.classList.add('feed-active');
    return () => document.body.classList.remove('feed-active');
  }, []);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const update = () => {
      const bounds = stage.getBoundingClientRect();
      setViewport({ width: Math.max(280, bounds.width), height: Math.max(360, bounds.height) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const worldSize = useMemo(() => ({
    width: Math.round(viewport.width * 1.7),
    height: Math.round(viewport.height * 1.7),
  }), [viewport]);
  const centerMap = useCallback(() => setPan(cameraRef.current), []);
  const handlePointerDown = (event) => {
    if (event.target.closest('[data-map-ui]')) {
      draggedRef.current = false;
      return;
    }
    if (event.button !== 0) return;
    pointerRef.current = {
      id: event.pointerId,
      pointerType: event.pointerType,
      captureTarget: event.target,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    draggedRef.current = false;
    try {
      event.target.setPointerCapture?.(event.pointerId);
    } catch {
      // O ponteiro pode já ter sido liberado pelo navegador.
    }
  };
  const handlePointerMove = (event) => {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    const deltaX = event.clientX - pointer.startX;
    const deltaY = event.clientY - pointer.startY;
    if (!draggedRef.current && Math.hypot(deltaX, deltaY) < 6) return;
    draggedRef.current = true;
    setIsDragging(true);
    const maxX = Math.max(0, (worldSize.width - viewport.width) / 2);
    const maxY = Math.max(0, (worldSize.height - viewport.height) / 2);
    setPan({
      x: Math.max(-maxX, Math.min(maxX, pointer.originX + deltaX)),
      y: Math.max(-maxY, Math.min(maxY, pointer.originY + deltaY)),
    });
  };
  const handlePointerUp = (event) => {
    const pointer = pointerRef.current;
    if (pointer?.id !== event.pointerId) return;
    pointerRef.current = null;
    setIsDragging(false);
    if (pointer.captureTarget.hasPointerCapture?.(event.pointerId)) {
      pointer.captureTarget.releasePointerCapture(event.pointerId);
    }
    if (draggedRef.current && pointer.pointerType !== 'touch') {
      window.setTimeout(() => { draggedRef.current = false; }, 0);
    }
  };
  const handlePointerCancel = () => {
    pointerRef.current = null;
    draggedRef.current = false;
    setIsDragging(false);
  };
  const handleMapClickCapture = (event) => {
    if (!draggedRef.current) return;
    if (event.detail === 0 || event.target.closest('[data-map-ui]')) {
      draggedRef.current = false;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    draggedRef.current = false;
  };

  useEffect(() => {
    setVisibleLimit(24);
    centerMap();
  }, [bubbleQuery, centerMap]);

  useEffect(() => {
    const query = bubbleQuery.trim();
    if (!query) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(false);
      setSearchPage(1);
      setSearchHasMore(false);
      return undefined;
    }

    let cancelled = false;
    setSearchResults([]);
    setSearchLoading(true);
    setSearchError(false);
    setSearchPage(1);
    setSearchHasMore(false);
    const timer = setTimeout(async () => {
      try {
        const response = await api.get('/bubbles', { params: { q: query, page: 1, limit: 50 }, skipAuthRedirect: !signed });
        if (!cancelled) {
          setSearchResults(response.data.bubbles || []);
          setSearchHasMore(Boolean(response.data.pagination?.hasMore));
        }
      } catch {
        if (!cancelled) setSearchError(true);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bubbleQuery, searchRetryKey, signed]);

  const conversations = useMemo(() => flattenConversations(rootBubbles), [rootBubbles]);
  const categoryBubbles = bubbleQuery.trim() ? searchResults : conversations;
  const selected = useMemo(() => selectFeedBubbles(categoryBubbles, visibleLimit), [categoryBubbles, visibleLimit]);
  const mapInsets = Math.round((worldSize.height - viewport.height) / 2 + 96);
  const positions = useMemo(() => layoutFeedBubbles(selected, worldSize, { topInset: mapInsets, bottomInset: mapInsets }), [selected, worldSize, mapInsets]);
  const initialCamera = useMemo(() => {
    const mobile = viewport.width <= 767 || (viewport.height <= 500 && window.matchMedia('(pointer: coarse)').matches);
    return mobile ? getMobileMapCamera(positions, worldSize, viewport) : { x: 0, y: 0 };
  }, [positions, worldSize, viewport]);
  useEffect(() => {
    cameraRef.current = initialCamera;
    const key = `${viewport.width}x${viewport.height}`;
    if (positions.length && centeredViewportRef.current !== key) {
      centeredViewportRef.current = key;
      centerMap();
    }
  }, [initialCamera, viewport.width, viewport.height, positions.length, centerMap]);
  const handleOpen = useCallback((id) => navigate(`/bubble/${id}`, signed ? { state: { backgroundLocation: location } } : undefined), [navigate, location, signed]);
  const handleBubbleSearch = (event) => {
    event.preventDefault();
    if (!bubbleQuery.trim()) {
      topicInputRef.current?.focus();
      return;
    }
    setSearchRetryKey((key) => key + 1);
  };

  const loadMore = async () => {
    if (bubbleQuery.trim()) {
      if (searchResults.length > visibleLimit) {
        setVisibleLimit((limit) => limit + 12);
        return;
      }
      if (!searchHasMore || searchLoading) return;
      const nextPage = searchPage + 1;
      setSearchLoading(true);
      try {
        const response = await api.get('/bubbles', { params: { q: bubbleQuery.trim(), page: nextPage, limit: 50 }, skipAuthRedirect: !signed });
        setSearchResults((previous) => [...previous, ...(response.data.bubbles || [])]);
        setSearchPage(nextPage);
        setSearchHasMore(Boolean(response.data.pagination?.hasMore));
      } catch {
        setSearchError(true);
      } finally {
        setSearchLoading(false);
      }
      return;
    }
    if (categoryBubbles.length > visibleLimit) {
      setVisibleLimit((limit) => limit + 12);
      return;
    }
    if (hasNextPage && !isFetchingNextPage) {
      await fetchNextPage();
      setVisibleLimit((limit) => limit + 12);
    }
  };

  return (
    <BubbleHUD>
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClickCapture={handleMapClickCapture}
        className={`feed-stage relative h-[100dvh] min-h-[34rem] w-full overflow-hidden bg-[#10171b] ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{ touchAction: 'none' }}
      >
        {searchParams.get('notice') === 'bubble-expired' && (
          <div data-map-ui="true" role="status" className="absolute left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-white/15 bg-[#17211c] px-4 py-2 text-center text-sm text-slate-200">
            Essa bolha já expirou ou não está mais disponível.
          </div>
        )}
        <section data-map-ui="true" aria-label="Pesquisar bolhas publicadas" className="map-search absolute left-5 top-4 z-40" data-expanded={compactSearchOpen} onKeyDown={(event) => {
          if (event.key === 'Escape' && compactSearchOpen) toggleCompactSearch();
        }}>
          <button type="button" ref={searchToggleRef} className="map-search-toggle map-mobile-glass" aria-expanded={compactSearchOpen} aria-controls="feed-search-form" aria-label={compactSearchOpen ? 'Fechar busca' : 'Abrir busca de bolhas'} onClick={toggleCompactSearch}>
              {compactSearchOpen ? <X size={17} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
              {!compactSearchOpen && <span className="map-search-label">Buscar</span>}
          </button>
          {compactSearchOpen && <form id="feed-search-form" role="search" aria-label="Pesquisar bolhas publicadas" onSubmit={handleBubbleSearch} className="feed-stage__filter">
            <button type="submit" aria-label="Pesquisar bolhas" title="Pesquisar bolhas" className="shrink-0 text-slate-400 transition-colors hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-100/50 rounded-full">
              <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <input
              ref={topicInputRef}
              id="feed-category-filter"
              type="search"
              aria-label="Pesquisar bolhas publicadas"
              aria-describedby="feed-search-help"
              autoComplete="off"
              maxLength={80}
              placeholder="Pesquisar bolhas"
              value={bubbleQuery}
              onChange={(event) => setBubbleQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-slate-100 outline-none placeholder:text-slate-400"
            />
            <span id="feed-search-help" className="sr-only">Busque bolhas publicadas pelo título, conteúdo, assunto ou nome de usuário.</span>
          </form>}
          {bubbleQuery.trim() && (
            <ul aria-label="Sugestões de bolhas publicadas" className="absolute left-0 top-12 z-50 m-0 max-h-80 w-[min(22rem,calc(100vw-3rem))] list-none overflow-y-auto rounded-2xl border border-white/10 bg-[#17211c]/[.98] p-1.5 shadow-2xl backdrop-blur-xl">
              {searchLoading ? (
                <li role="status" className="px-3 py-3 text-sm text-slate-400">Buscando bolhas…</li>
              ) : searchError ? (
                <li className="px-3 py-3 text-sm text-rose-200">Não foi possível carregar sugestões.</li>
              ) : searchResults.length > 0 ? (
                searchResults.slice(0, 6).map((bubble) => {
                  const title = (bubble.title || bubble.content || 'Conversa sem título').trim();
                  return (
                    <li key={bubble._id}>
                      <button
                        type="button"
                        aria-label={`Abrir bolha: ${title}`}
                        onClick={() => handleOpen(bubble._id)}
                        className="flex w-full flex-col items-start gap-1 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/[.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-100/50"
                      >
                        <span className="w-full truncate text-sm font-semibold text-slate-100">{title}</span>
                        <span className="w-full truncate text-xs text-slate-400">{bubble.subject || 'Geral'}{bubble.author?.username ? ` · @${bubble.author.username}` : ''}</span>
                      </button>
                    </li>
                  );
                })
              ) : !searchLoading && !searchError ? (
                <li className="px-3 py-3 text-sm text-slate-400">Nenhuma bolha publicada corresponde à busca.</li>
              ) : null}
            </ul>
          )}
        </section>

        {isLoading ? (
          <div role="status" className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">As conversas estão chegando…</div>
        ) : isError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-rose-200">Não foi possível carregar as conversas agora.</p>
            <button type="button" onClick={() => refetch()} className="rounded-full border border-white/20 px-4 py-2 text-sm text-white">Tentar novamente</button>
          </div>
        ) : bubbleQuery.trim() && searchLoading ? (
          <div role="status" className="absolute inset-0 flex items-center justify-center text-sm text-slate-300">Buscando bolhas publicadas…</div>
        ) : bubbleQuery.trim() && searchError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
            <p className="text-sm text-rose-200">Não foi possível pesquisar as bolhas agora.</p>
            <button type="button" onClick={() => setSearchRetryKey((key) => key + 1)} className="rounded-full border border-white/20 px-4 py-2 text-sm text-white">Tentar novamente</button>
          </div>
        ) : categoryBubbles.length === 0 ? (
          <div data-map-ui="true" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <MessageCircle size={38} strokeWidth={1.3} className="text-cyan-200" aria-hidden="true" />
            <p className="max-w-sm text-sm text-slate-300">{bubbleQuery.trim()
              ? `Nenhuma bolha publicada encontrada para “${bubbleQuery.trim()}”.`
              : 'Ainda não há conversas. Uma ideia pode ser a primeira.'}</p>
            {!bubbleQuery.trim() && <button data-map-ui="true" type="button" onClick={() => navigate('/feed?panel=create')} className="rounded-full bg-violet-600 px-4 py-2 text-sm font-semibold text-white">Criar uma bolha</button>}
          </div>
        ) : (
          <>
            <div
              aria-label="Mapa interativo de conversas; arraste para explorar e toque numa bolha para abrir"
              className="pointer-events-none absolute z-[1]"
              style={{
                width: worldSize.width,
                height: worldSize.height,
                left: `calc(50% - ${worldSize.width / 2}px + ${pan.x}px)`,
                top: `calc(50% - ${worldSize.height / 2}px + ${pan.y}px)`,
                transition: isDragging || reducedMotion ? 'none' : 'left 220ms ease-out, top 220ms ease-out',
              }}
            >
              <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
                {positions.map((node) => {
                  const parent = positions.find((candidate) => candidate.id === node.parentId);
                  if (!parent) return null;
                  const color = CATEGORY_COLORS[node.category.id] || '#9db4c0';
                  return <line key={`${parent.id}-${node.id}`} x1={parent.x} y1={parent.y} x2={node.x} y2={node.y} stroke={color} strokeOpacity="0.22" strokeWidth="1.5" strokeDasharray="4 7" />;
                })}
              </svg>
              <div className="pointer-events-auto absolute inset-0">
                <AnimatePresence mode="popLayout">
                  {positions.map((node, index) => <FloatingBubble key={node.id} node={node} index={index} reducedMotion={reducedMotion || isDragging} onOpen={handleOpen} />)}
                </AnimatePresence>
              </div>
            </div>
            {(bubbleQuery.trim() ? searchResults.length > selected.length || searchHasMore : categoryBubbles.length > selected.length || hasNextPage) && (
              <button data-map-ui="true" type="button" onClick={loadMore} disabled={bubbleQuery.trim() ? searchLoading : isFetchingNextPage} className="feed-stage__load-more absolute left-1/2 z-30 -translate-x-1/2 rounded-full border border-white/15 bg-slate-950/90 px-4 py-2 text-xs font-semibold text-white shadow-lg disabled:opacity-60">
                {(bubbleQuery.trim() ? searchLoading : isFetchingNextPage) ? 'Carregando conversas…' : 'Mostrar mais conversas'}
              </button>
            )}
          </>
        )}
        <div data-map-ui="true" className="map-center-controls">
          {mapPulse > 0 && !reducedMotion && <span key={mapPulse} className="map-center-pulse" aria-hidden="true" />}
          <button type="button" aria-label="Centralizar mapa" title="Centralizar mapa" onClick={() => {
            centerMap();
            setMapPulse((value) => value + 1);
          }}><LocateFixed size={18} aria-hidden="true" /><span className="map-center-label">Centralizar</span></button>
        </div>
      </div>
      {createOpen && signed && (
        <div className="lean-action-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) navigate('/feed', { replace: true }); }}>
          <CreateBubblePage embedded onClose={() => navigate('/feed', { replace: true })} />
        </div>
      )}
    </BubbleHUD>
  );
}
