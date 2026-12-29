import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import SceneTitle from "./SceneTitle";
import SceneBubbleCopy from "./SceneBubbleCopy";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Flag, Heart, Map as MapIcon, MessageCircle, Trash2, Wind } from "lucide-react";
import api from "../services/api";
import { selectRelatedBubble } from "../utils/relatedBubble";
import { formatLifetimeGain } from "../utils/formatLifetimeGain";
import { readScenePosition, saveScenePosition, sceneBackSteps, sceneDeparture, sceneMapSteps } from "../utils/sceneNavigation";
import "../styles/conversation-scene.css";

const nameOf = (comment) => comment?.author?.username || "pessoa";
const idOf = (value) => String(value?._id || value?.id || value || "");

function rememberVisit(id) {
  try {
    const visits = JSON.parse(sessionStorage.getItem("bolha:visited-conversations") || "[]");
    const next = [...new Set([...visits.map(String), String(id)])].slice(-200);
    sessionStorage.setItem("bolha:visited-conversations", JSON.stringify(next));
    return next;
  } catch {
    return [String(id)];
  }
}

function RelatedConversation({ bubble, onOpen }) {
  return (
    <aside className="scene-related" aria-label="Outra bolha">
      <p className="scene-eyebrow">Outra bolha</p>
      <button type="button" className="scene-related__orb" onClick={() => onOpen(bubble)}>
        {bubble.mediaUrl && <img className="scene-related__image" src={bubble.mediaUrl} alt="" onError={event => { event.currentTarget.style.display = "none"; }} />}
        <span className="scene-related__subject">{bubble.subject}</span>
        <span className="scene-related__title">{bubble.title}</span>
        <span className="scene-related__link"><ArrowUpRight size={15} aria-hidden="true" /> Abrir conversa</span>
      </button>
    </aside>
  );
}

function SceneAuthor({ author, bubble, onReport, onOpenProfile, mobile = false }) {
  return (
    <div className={`scene-author${mobile ? " scene-author--mobile" : " scene-author--desktop"}`}>
      {author && author !== "Anônimo"
        ? <button type="button" onClick={onOpenProfile} className="inline-flex items-center gap-1.5">
          {bubble.author?.avatarUrl && <img src={bubble.author.avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />}
          Por {bubble.author?.displayName ? `${bubble.author.displayName} · ` : ''}@{author}
        </button>
        : <span>Por @anonimo</span>}
      {bubble.hasLeaked && <span>Vazou para outros temas</span>}
      <button type="button" onClick={() => onReport(null)}>Denunciar</button>
    </div>
  );
}

function FocusedCommentCopy({ text }) {
  const textRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);

  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element) return undefined;
    const measure = () => setCanExpand(text.length > 140 || element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return <>
    <p ref={textRef} className={`scene-comment-focus__text${expanded ? " is-expanded" : " is-preview"}`} tabIndex={expanded ? 0 : undefined}>
      {text}
    </p>
    {canExpand && <button type="button" className="scene-comment-focus__expand" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? "Mostrar prévia" : "Ler comentário completo"}</button>}
  </>;
}

function Discussion({ bubbleId, active, submitting, onSubmit, onReport, openComposerSignal, onFocusCommentChange }) {
  const location = useLocation();
  const navigate = useNavigate();
  const focusId = new URLSearchParams(location.search).get("comment");
  const [data, setData] = useState({ comments: [], ancestors: [], comment: null, hasMore: false, page: 1 });
  const [status, setStatus] = useState("loading");
  const [draft, setDraft] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const headingRef = useRef(null);
  const composerRef = useRef(null);
  const focusComposerAfterOpen = useRef(false);
  const handledComposerSignal = useRef(openComposerSignal);
  const [composerOpen, setComposerOpen] = useState(false);
  const previousFocus = useRef(null);
  const positions = useRef(new Map());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setStatus("loading");
      onFocusCommentChange(null, focusId, "loading");
      try {
        const [list, focus] = await Promise.all([
          api.get(`/bubbles/${bubbleId}/comments`, { params: { parentCommentId: focusId || "root" } }),
          focusId ? api.get(`/bubbles/${bubbleId}/comments/${focusId}`) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setData({ ...list.data, comment: focus?.data.comment || null, ancestors: focus?.data.ancestors || [] });
        onFocusCommentChange(focus?.data.comment || null, focusId, "ready");
        setStatus("ready");
      } catch {
        onFocusCommentChange(null, focusId, "error");
        if (!cancelled) setStatus("error");
      }
    }
    load();
    return () => { cancelled = true; };
  }, [bubbleId, focusId, revision, onFocusCommentChange]);

  useEffect(() => {
    setComposerOpen(false);
    focusComposerAfterOpen.current = false;
  }, [focusId]);

  useEffect(() => {
    if (!openComposerSignal || handledComposerSignal.current === openComposerSignal) return;
    handledComposerSignal.current = openComposerSignal;
    focusComposerAfterOpen.current = true;
    setComposerOpen(true);
  }, [openComposerSignal]);

  useEffect(() => {
    if (!composerOpen || status !== "ready" || !focusComposerAfterOpen.current) return undefined;
    focusComposerAfterOpen.current = false;
    const frame = requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      composerRef.current?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
      composerRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [composerOpen, openComposerSignal, status]);

  useEffect(() => {
    const current = focusId || "root";
    if (status === "ready" && previousFocus.current !== current && previousFocus.current !== null) {
      const saved = positions.current.get(current) || readScenePosition("discussion:" + location.key);
      if (saved) {
        const overlay = headingRef.current?.closest(".lean-action-overlay");
        if (overlay) overlay.scrollTop = saved.scroll;
        else window.scrollTo(0, saved.scroll);
        document.getElementById(saved.focus)?.focus({ preventScroll: true });
      } else {
        headingRef.current?.focus({ preventScroll: true });
        headingRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
      }
    }
    if (status === "ready") previousFocus.current = current;
  }, [focusId, status, location.key]);

  function openComment(id) {
    const overlay = headingRef.current?.closest(".lean-action-overlay");
    const position = {
      scroll: overlay ? overlay.scrollTop : window.scrollY,
      focus: document.activeElement?.id,
    };
    positions.current.set(focusId || "root", position);
    saveScenePosition("discussion:" + location.key, position);
    const params = new URLSearchParams(location.search);
    if (id) params.set("comment", id); else params.delete("comment");
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : "" }, {
      state: { ...location.state, commentNavigation: true, scenePrevious: sceneDeparture(location, window.history.state?.idx) },
    });
    setDraft("");
  }

  async function more() {
    setLoadingMore(true);
    try {
      const { data: next } = await api.get(`/bubbles/${bubbleId}/comments`, {
        params: { parentCommentId: focusId || "root", page: (data.page || 1) + 1 },
      });
      setData(prev => ({ ...prev, ...next, comments: [...next.comments, ...prev.comments] }));
    } catch {
      setStatus("more-error");
    } finally { setLoadingMore(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!draft.trim() || !active || submitting) return;
    if (await onSubmit(draft.trim(), focusId)) {
      setDraft("");
      setRevision(v => v + 1);
    }
  }

  return (
    <section className="scene-discussion" aria-label="Discussão coletiva">
      {focusId && (
        <nav className="scene-crumbs" aria-label="Contexto da conversa">
          <button type="button" onClick={() => openComment(null)}>Conversa original</button>
          {data.ancestors?.map(c => <button key={c._id} type="button" onClick={() => openComment(c._id)}>@{nameOf(c)}</button>)}
        </nav>
      )}
      {focusId && data.ancestors?.length > 0 && status === "ready" && (
        <div className="scene-parent">
          <span>Comentário pai</span>
          <button type="button" onClick={() => openComment(data.ancestors.at(-1)._id)}>
            @{nameOf(data.ancestors.at(-1))} · {data.ancestors.at(-1).text}
          </button>
        </div>
      )}
      <h2 ref={headingRef} tabIndex={-1}>{focusId ? "Respostas" : "Discussão coletiva"}</h2>
      {status === "loading" && <p role="status">Carregando comentários…</p>}
      {status === "error" && <p role="alert">Não foi possível carregar este contexto. <button onClick={() => setRevision(v => v + 1)}>Tentar novamente</button></p>}
      {(status === "ready" || status === "more-error") && (
        <>
          <div className="scene-comment-list">
            {(data.comments || []).map(c => (
              <div className="scene-comment" key={c._id}
                onPointerEnter={event => { event.currentTarget.dataset.motionPaused = "true"; }}
                onPointerLeave={event => {
                  if (!event.currentTarget.matches(":focus-within")) delete event.currentTarget.dataset.motionPaused;
                }}
                onFocusCapture={event => { event.currentTarget.dataset.motionPaused = "true"; }}
                onBlurCapture={event => {
                  if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) {
                    delete event.currentTarget.dataset.motionPaused;
                  }
                }}>
                <button id={"scene-comment-" + c._id} type="button" className="scene-comment__open"
                  onClick={() => openComment(c._id)} aria-label={`Abrir resposta de @${nameOf(c)}: ${c.text}`}>
                  <span className="scene-comment__author">@{nameOf(c)}</span>
                  <span className="scene-comment__preview">{c.text}</span>
                  <MessageCircle className="scene-comment__reply-icon" size={17} aria-hidden="true" />
                </button>
                <button type="button" className="scene-comment__report" aria-label={`Denunciar comentário de @${nameOf(c)}`}
                  onClick={() => onReport(c._id)}><Flag size={14} aria-hidden="true" /></button>
              </div>
            ))}
          </div>
          {!data.comments?.length && <p className="scene-muted">{focusId ? "Ainda não há respostas." : "Ainda não há comentários."}</p>}
          {data.hasMore && <button type="button" className="scene-quiet" disabled={loadingMore} onClick={more}>{loadingMore ? "Carregando…" : "Carregar anteriores"}</button>}
          {status === "more-error" && <p role="alert">Não foi possível carregar os anteriores. Tente novamente.</p>}
          {composerOpen && <form className="scene-reply" onSubmit={submit}>
            <div className="scene-reply__heading">
              <label htmlFor="scene-reply-text">{focusId ? "Responder a este comentário" : "Escrever comentário"}</label>
              <button type="button" className="scene-quiet" onClick={() => setComposerOpen(false)}>Fechar</button>
            </div>
            <textarea ref={composerRef} id="scene-reply-text" value={draft} onChange={e => setDraft(e.target.value)} maxLength={280} rows={3} disabled={!active || submitting} placeholder="Sua ideia…" />
            <div><small>+1 minuto de vida</small><button type="submit" disabled={!active || submitting || !draft.trim()}>{submitting ? "Enviando…" : focusId ? "Responder" : "Comentar"}</button></div>
          </form>}
        </>
      )}
    </section>
  );
}

export default function ConversationScene({ bubble, active, lifePct, timeLabel, author, likes, sopros, liked, breathed,
  feedback, gain, announcement, isAuthor, mediaLoadError, onMediaError, onLike, onSopro, onDelete, onReport, onComment, submitting, message }) {
  const navigate = useNavigate();
  const location = useLocation();
  const focusId = new URLSearchParams(location.search).get("comment");
  const [focusedContext, setFocusedContext] = useState({ id: null, comment: null, status: "ready" });
  const [candidates, setCandidates] = useState([]);
  const [visited, setVisited] = useState([]);
  const [expandedBubble, setExpandedBubble] = useState(false);
  const [smallMediaSize, setSmallMediaSize] = useState(null);
  const [expandedSize, setExpandedSize] = useState(null);
  const [openComposerSignal, setOpenComposerSignal] = useState(0);
  const closeExpandedRef = useRef(null);
  const readMoreRef = useRef(null);
  const bubbleId = idOf(bubble);
  const focusedComment = focusId && focusedContext.id === focusId ? focusedContext.comment : null;
  const focusedCommentStatus = focusId && focusedContext.id === focusId ? focusedContext.status : "loading";
  const handleFocusedCommentChange = useCallback((comment, commentId, status) => {
    setFocusedContext({ id: commentId, comment, status });
  }, []);
  const sceneRef = useRef(null);
  const locationKeyRef = useRef(location.key);
  locationKeyRef.current = location.key;

  useEffect(() => {
    if (!expandedBubble) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        setExpandedBubble(false);
        requestAnimationFrame(() => readMoreRef.current?.focus({ preventScroll: true }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    closeExpandedRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [expandedBubble]);

  function closeExpanded() {
    setExpandedBubble(false);
    requestAnimationFrame(() => readMoreRef.current?.focus({ preventScroll: true }));
  }

  useEffect(() => {
    const overlay = sceneRef.current?.closest(".lean-action-overlay");
    const saved = readScenePosition("scene:" + locationKeyRef.current)?.scroll || 0;
    const scroller = overlay || document.scrollingElement;
    if (!scroller || !saved) {
      if (overlay) overlay.scrollTop = 0; else window.scrollTo(0, 0);
      return undefined;
    }
    // A discussão e a sugestão chegam depois do primeiro render. Aguarde espaço
    // suficiente para não perder a posição quando o navegador limitar o scroll.
    let observer;
    const stop = () => observer?.disconnect();
    const restore = () => {
      if (scroller.scrollHeight - scroller.clientHeight < saved) return;
      scroller.scrollTop = saved;
      stop();
    };
    observer = new ResizeObserver(restore);
    if (sceneRef.current) observer.observe(sceneRef.current);
    const events = ["wheel", "touchstart", "pointerdown", "keydown"];
    events.forEach(event => window.addEventListener(event, stop, { passive: true }));
    restore();
    const timeout = window.setTimeout(stop, 3000);
    return () => {
      stop();
      events.forEach(event => window.removeEventListener(event, stop));
      window.clearTimeout(timeout);
    };
  }, [bubbleId]);

  useEffect(() => {
    setVisited(rememberVisit(bubbleId));
    let cancelled = false;
    // A mesma listagem de bolhas ativas usada pelo mapa, sem criar ranking.
    api.get("/bubbles", { params: { page: 1, limit: 50 }, skipAuthRedirect: true })
      .then(({ data }) => { if (!cancelled) setCandidates(data.bubbles || []); })
      .catch(() => { if (!cancelled) setCandidates([]); });
    return () => { cancelled = true; };
  }, [bubbleId]);

  useEffect(() => {
    setSmallMediaSize(null);
  }, [bubbleId, bubble.mediaUrl]);

  useLayoutEffect(() => {
    if (!expandedBubble) return undefined;
    const copy = sceneRef.current?.querySelector(".scene-copy--expanded");
    if (!copy) return undefined;
    const measure = () => {
      const viewport = window.visualViewport;
      const viewportWidth = Math.min(window.innerWidth, viewport?.width || window.innerWidth);
      const viewportHeight = Math.min(window.innerHeight, viewport?.height || window.innerHeight);
      const maximum = Math.max(1, Math.floor(Math.min(viewportWidth - 20, viewportHeight - 112)));
      const minimum = Math.min(maximum, Math.max(200, Math.floor(viewportWidth * .76)));
      const style = getComputedStyle(copy);
      const probe = document.createElement("div");
      Object.assign(probe.style, {
        position: "fixed", visibility: "hidden", pointerEvents: "none",
        font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
        whiteSpace: "pre-wrap", overflowWrap: "anywhere",
      });
      probe.textContent = bubble.content || "";
      document.body.appendChild(probe);
      let size = minimum;
      try {
        // A área segura central é um quadrado inscrito na membrana.
        for (; size < maximum; size = Math.min(maximum, size + 8)) {
          probe.style.width = `${size * .66}px`;
          if (probe.getBoundingClientRect().height + 88 <= size * .66) break;
        }
      } finally {
        probe.remove();
      }
      setExpandedSize(size);
    };
    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, [expandedBubble, bubble.content]);

  const related = useMemo(() => selectRelatedBubble(candidates, bubble, visited), [candidates, bubble, visited]);
  function openRelated(item) {
    const overlay = sceneRef.current?.closest(".lean-action-overlay");
    saveScenePosition("scene:" + location.key, { scroll: overlay ? overlay.scrollTop : window.scrollY });
    navigate(`/bubble/${idOf(item)}`, {
      state: { ...location.state, fromBubble: bubbleId, fromBubbleTitle: bubble.title, commentNavigation: false,
        scenePrevious: sceneDeparture(location, window.history.state?.idx) },
    });
  }
  function goBack() {
    if (sceneBackSteps(location.state, window.history.state?.idx) || canReturnToExplore) navigate(-1);
  }

  const canReturnToExplore = Boolean(location.state?.fromExplore?.startsWith('/explore') && window.history.state?.idx > 0);

  function goToMap() {
    const steps = sceneMapSteps(location.state, window.history.state?.idx);
    if (steps) navigate(-steps);
    else navigate("/feed", { replace: true, state: null });
  }

  return (
    <main ref={sceneRef} className="conversation-scene">
      <div className="scene-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement?.milliseconds > 0 && <span key={announcement.stamp}>Tempo acrescentado: {formatLifetimeGain(announcement.milliseconds)}</span>}
      </div>
      {gain && createPortal(
        <span key={gain.stamp} className="scene-gain scene-gain--mobile" aria-hidden="true">{formatLifetimeGain(gain.milliseconds)}</span>,
        document.body
      )}
      <header className="scene-header">
        {(sceneBackSteps(location.state, window.history.state?.idx) > 0 || canReturnToExplore) && <button type="button" onClick={goBack}><ArrowLeft size={18} aria-hidden="true" /> Voltar</button>}
        <button type="button" onClick={goToMap}><MapIcon size={18} aria-hidden="true" /> Mapa</button>
        {isAuthor && <button type="button" className="scene-delete" onClick={onDelete} aria-label="Excluir bolha"><Trash2 size={17} aria-hidden="true" /></button>}
      </header>
      {message?.texto && <p className={`scene-message ${message.tipo === "erro" ? "is-error" : ""}`} role="status">{message.texto}</p>}
      <div className="scene-layout">
        {expandedBubble && <div className="scene-expanded-backdrop" aria-hidden="true" onClick={closeExpanded} />}
        <div className="scene-reading">
          {focusId ? <article className="scene-idea scene-idea--comment" aria-label="Comentário em foco">
            <div className="scene-idea__content">
              <p className="scene-eyebrow">Comentário</p>
              {focusedComment ? <>
                <p className="scene-comment-focus__author">@{nameOf(focusedComment)}</p>
                <FocusedCommentCopy key={idOf(focusedComment)} text={focusedComment.text} />
                <button type="button" className="scene-comment-focus__report"
                  aria-label={`Denunciar comentário de @${nameOf(focusedComment)}`}
                  onClick={() => onReport(idOf(focusedComment))}><Flag size={15} aria-hidden="true" /> Denunciar</button>
              </> : <p className="scene-comment-focus__text" role={focusedCommentStatus === "error" ? "alert" : "status"}>
                {focusedCommentStatus === "error" ? "Este comentário não está disponível." : "Abrindo comentário…"}
              </p>}
            </div>
            {focusedComment && <button type="button" className="scene-comment-focus__reply"
              aria-label="Responder ao comentário" onClick={() => setOpenComposerSignal(signal => signal + 1)}>
              <MessageCircle size={18} aria-hidden="true" />
            </button>}
          </article> : <article className={`scene-idea${expandedBubble ? " scene-idea--expanded" : ""}${bubble.mediaUrl && !mediaLoadError ? " scene-idea--with-media" : ""}`}
            style={expandedBubble && expandedSize ? { "--scene-expanded-size": `${expandedSize}px` } : undefined}
            role={expandedBubble ? "dialog" : undefined}
            aria-modal={expandedBubble ? "true" : undefined}
            aria-label={expandedBubble ? "Texto completo da conversa" : undefined}
            onKeyDown={expandedBubble ? event => {
              if (event.key !== "Tab") return;
              const controls = [...event.currentTarget.querySelectorAll('button:not([disabled]), a[href], [tabindex="0"]')]
                .filter(element => element.getClientRects().length);
              if (!controls.length) return;
              const first = controls[0];
              const last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
              }
            } : undefined}>
            <svg className="scene-idea__ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="49.5" className="scene-idea__track" />
              <circle cx="50" cy="50" r="49.5" pathLength="100" strokeDasharray={`${lifePct * 100} 100`} className="scene-idea__progress" />
            </svg>
            {feedback?.like > 0 && <svg key={feedback.like} className="scene-idea__feedback scene-idea__feedback--like" data-scene-effect="like" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="49.5" pathLength="100" />
            </svg>}
            {feedback?.breath > 0 && <svg key={feedback.breath} className="scene-idea__feedback scene-idea__feedback--breath" data-scene-effect="breath" viewBox="0 0 100 100" aria-hidden="true">
              <circle className="scene-idea__feedback-life" cx="50" cy="50" r="49.5" pathLength="100" strokeDasharray={`${lifePct * 100} 100`} />
              <circle className="scene-idea__air scene-idea__air--one" cx="50" cy="50" r="49.5" pathLength="100" />
              <circle className="scene-idea__air scene-idea__air--two" cx="50" cy="50" r="49.5" pathLength="100" />
            </svg>}
            {gain && <span key={gain.stamp} className={`scene-gain scene-gain--desktop scene-gain--${gain.kind}`} aria-hidden="true">
              {formatLifetimeGain(gain.milliseconds)}
            </span>}
            {bubble.mediaUrl && !mediaLoadError && <div
              className={`scene-idea__media-layer${smallMediaSize ? " scene-idea__media-layer--small" : ""}`}
              style={smallMediaSize ? { "--scene-small-media-size": `${smallMediaSize}px` } : undefined}>
              <img className="scene-media" src={bubble.mediaUrl} alt="Imagem anexada à conversa"
                onLoad={event => {
                  const image = event.currentTarget;
                  const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
                  setSmallMediaSize(longestSide > 0 && longestSide < 320 ? Math.round(longestSide * 1.35) : null);
                }} onError={onMediaError} />
            </div>}
            <div className="scene-idea__content">
            {bubble.subject && <p className="scene-eyebrow">{bubble.subject}</p>}
            <SceneTitle>{bubble.title}</SceneTitle>
            {bubble.content && <SceneBubbleCopy
              expanded={expandedBubble}
              triggerRef={readMoreRef}
              onExpand={next => {
                setExpandedBubble(Boolean(next));
              }}
            >{bubble.content}</SceneBubbleCopy>}
            <SceneAuthor author={author} bubble={bubble} onReport={onReport}
              onOpenProfile={() => navigate("/profile/" + encodeURIComponent(author))} />
            </div>
            {expandedBubble && <button ref={closeExpandedRef} type="button" className="scene-expanded-close"
              aria-label="Fechar texto ampliado" onClick={() => {
                closeExpanded();
              }}>Fechar</button>}
            <div className="scene-life" role="img" aria-label={`${timeLabel}, ${Math.round(lifePct * 100)}% de vida`}>
              <strong>{Math.round(lifePct * 100)}%</strong><span>Vida</span>
            </div>
            <div className="scene-actions" role="group" aria-label="Ações da conversa">
              <button type="button" aria-label={`Curtir, ${likes} curtidas`} aria-pressed={liked} onClick={onLike} disabled={!active}>
                <Heart size={18} aria-hidden="true" /><span aria-hidden="true">{likes}</span>
              </button>
              <button type="button" aria-label={`Penso assim, ${sopros} sopros`} aria-pressed={breathed} onClick={onSopro} disabled={!active}>
                <Wind size={18} aria-hidden="true" /><span aria-hidden="true">{sopros}</span>
              </button>
              <button type="button" aria-label="Comentários" onClick={() => {
                setExpandedBubble(false);
                setOpenComposerSignal(signal => signal + 1);
              }}>
                <MessageCircle size={18} aria-hidden="true" />
              </button>
            </div>
          </article>}
          {!focusId && <div className="scene-mobile-meta">
            <p className="scene-time">{timeLabel}</p>
            <SceneAuthor mobile author={author} bubble={bubble} onReport={onReport}
              onOpenProfile={() => navigate("/profile/" + encodeURIComponent(author))} />
          </div>}
        </div>
        <div className="scene-side">
          {related && <RelatedConversation bubble={related} onOpen={openRelated} />}
        </div>
        <div id="scene-discussion">
            <Discussion key={bubbleId} bubbleId={bubbleId} active={active} submitting={submitting} onSubmit={onComment}
              onReport={id => onReport(id)} openComposerSignal={openComposerSignal}
              onFocusCommentChange={handleFocusedCommentChange} />
        </div>
      </div>
    </main>
  );
}
