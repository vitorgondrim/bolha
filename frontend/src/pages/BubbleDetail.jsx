// ============================================================
// BOLHA 🫧 - Camara de Pensamento
// Rota: /bubble/:id
//
// CONCEITO VISUAL:
//   Nao eh uma "pagina de post". Eh uma CAMARA.
//   Voce esta DENTRO da bolha. O pensamento eh o centro.
//   Ao redor: ecos de quem soprou, ramificacoes, criar nova.
//
//   Parece um cerebro/mente expandindo ideias.
//   Tudo eh organico, pulsante, vivo.
//
//   Estrutura:
//   ┌─ Cabecalho flutuante ──────────────────────────────┐
//   │  ← Voltar     🫧 2     ⚡ VAZOU     🗑️            │
//   ├─ O Pensamento (centro, grande) ────────────────────┤
//   │                                                     │
//   │           💭 "TITULO"                               │
//   │           #assunto                                  │
//   │           "conteudo em destaque"                    │
//   │           @autor                                    │
//   │           ████████████░░ 65%                        │
//   │           ⏳ 23h restante                           │
//   │                                                     │
//   ├─ Orbe de acoes (flutuando ao redor) ───────────────┤
//   │     ❤️ Curtir     🫧 Pensar     💬 Comentar        │
//   │                                                     │
//   ├─ Ecos (vozes de quem pensa igual) ──────────────────┤
//   │     💭 "Concordo" - @maria                          │
//   │     💭 "Faz sentido" - @pedro                       │
//   │                                                     │
//   ├─ Ramificacoes (novas bolhas daqui) ─────────────────┤
//   │     🫧 Titulo da ramificacao       →               │
//   │     🫧 Outra ideia                 →               │
//   │                                                     │
//   └─ Criar nova ramificacao ────────────────────────────┘
//        [O que isso faz voce pensar?....................]
//        [🫧 Criar ramificacao]
// ============================================================

import { Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Clock3, Heart, MessageCircle, Share2, Trash2, Wind } from "lucide-react";
import useAuth from "../hooks/useAuth";
import TimeContext from "../contexts/TimeContextValue";
import BubbleHUD from "../components/BubbleHUD";
import useToast from "../hooks/useToast";
import { useBubbleEvents } from "../hooks/useBubbleEvents";
import api from "../services/api";
import { updateCachedBubbleExpiry } from "../utils/bubbleLife";

const REPORT_REASONS = [
  { value: "spam", label: "Spam ou publicidade" },
  { value: "harassment", label: "Assédio" },
  { value: "hate", label: "Discurso de ódio" },
  { value: "violence", label: "Violência" },
  { value: "sexual", label: "Conteúdo sexual" },
  { value: "other", label: "Outro motivo" },
];

function DetailFrame({ embedded, children }) {
  return embedded ? <Fragment>{children}</Fragment> : <BubbleHUD>{children}</BubbleHUD>;
}

export default function BubbleDetail({ embedded = false }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, refreshUser } = useAuth();
  const { timeNow } = useContext(TimeContext);

  const [bolha, setBolha] = useState(null);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState({ texto: "", tipo: "" });
  const [comentario, setComentario] = useState("");
  const [comentEnviando, setComentEnviando] = useState(false);
  const [carregandoComentariosAnteriores, setCarregandoComentariosAnteriores] = useState(false);
  const [mostrarComents, setMostrarComents] = useState(true);
  const [animSopro, setAnimSopro] = useState(false);
  const soproAnimationTimer = useRef(null);
  const queryClient = useQueryClient();
  useEffect(() => () => window.clearTimeout(soproAnimationTimer.current), []);
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSending, setReportSending] = useState(false);
  const toast = useToast();

  // 🔥 Estado local para contador de sopros (sincronizado com resposta da API)

  const mostrarMsg = useCallback((texto, tipo = "info") => {
    setMsg({ texto, tipo });
    setTimeout(() => setMsg({ texto: "", tipo: "" }), 3000);
  }, []);

  // ============================================================
  // CARREGAR BOLHA
  // ============================================================
  useEffect(() => {
    let cancel = false;
    async function carregar() {
      setCarregando(true);
      setMediaLoadError(false);
      try {
        const res = await api.get(`/bubbles/${id}`);
        if (!cancel) {
          setBolha(res.data.bubble);
        }
      } catch (error) {
        if (!cancel) {
          if (error.response?.status === 404 || error.response?.status === 410) {
            navigate('/feed?notice=bubble-expired', { replace: true });
            return;
          }
          setErro("Bolha nao encontrada");
          setMsg({ texto: "Essa bolha estourou ou nao existe", tipo: "erro" });
        }
      } finally {
        if (!cancel) setCarregando(false);
      }
    }
    carregar();
    return () => { cancel = true; };
  }, [id, navigate]);

  // ============================================================
  // SOCKET: EVENTOS EM TEMPO REAL (substitui polling)
  // ============================================================
  const handleBubbleUpdated = useCallback((data) => {
    setBolha((prev) => {
      if (!prev || prev._id !== data.bubbleId) return prev;
      return {
        ...prev,
        likes: data.likesCount !== undefined
          ? Array.from({ length: data.likesCount }, (_, i) => prev.likes?.[i] || `placeholder_${i}`)
          : prev.likes,
        sopros: data.soprosCount !== undefined
          ? Array.from({ length: data.soprosCount }, (_, i) => prev.sopros?.[i] || `placeholder_${i}`)
          : prev.sopros,
        expiresAt: data.expiresAt || prev.expiresAt,
        hasLeaked: data.hasLeaked ?? prev.hasLeaked,
        commentsCount: data.commentsCount ?? prev.commentsCount ?? prev.comments?.length ?? 0,
      };
    });
  }, []);

  const handleBubblePopped = useCallback((data) => {
    if (data.bubbleId === id) {
      mostrarMsg("💥 Alguém estourou esta bolha!", "info");
    }
  }, [id, mostrarMsg]);

  const handleBubbleDeleted = useCallback((data) => {
    if (data.bubbleId === id) {
      mostrarMsg("🗑️ Esta bolha foi excluída pelo autor", "erro");
      setTimeout(() => navigate("/feed"), 2000);
    }
  }, [id, navigate, mostrarMsg]);

  const handleBubblePromoted = useCallback((data) => {
    if (String(data.bubbleId) !== String(id)) return;
    setBolha((prev) => prev ? {
      ...prev,
      parentBubble: null,
      depthLevel: 0,
      isOrphan: true,
      promotedFromChild: true,
      oxygenLevel: data.oxygenLevel ?? prev.oxygenLevel,
      expiresAt: data.expiresAt ?? prev.expiresAt,
    } : prev);
    mostrarMsg(data.message || 'Sua bolha foi promovida e agora é independente.', 'info');
  }, [id, mostrarMsg]);

  const handleBubbleDied = useCallback((data) => {
    if (String(data.bubbleId) !== String(id)) return;
    const diedAt = data.diedAt || new Date().toISOString();
    setBolha((prev) => prev ? {
      ...prev,
      oxygenLevel: 0,
      diedAt,
      expiresAt: diedAt,
    } : prev);
    mostrarMsg(data.message || 'Esta bolha morreu por falta de conversa.', 'info');
  }, [id, mostrarMsg]);

  // Registra listeners de tempo real para esta bolha
  useBubbleEvents(id, {
    onBubbleUpdated: handleBubbleUpdated,
    onBubblePopped: handleBubblePopped,
    onBubbleDeleted: handleBubbleDeleted,
    onBubblePromoted: handleBubblePromoted,
    onBubbleDied: handleBubbleDied,
  });

  // Recarrega dados completos do servidor (usado apenas em ações do usuário)
  const recarregar = async () => {
    try {
      const res = await api.get(`/bubbles/${id}`);
      setBolha(res.data.bubble);
    } catch {
      // Erro silenciado — bolha pode ter expirado entre o clique e a requisição
    }
  };

  const carregarComentariosAnteriores = async () => {
    if (!bolha?._id || !bolha.commentsHasMore || carregandoComentariosAnteriores) return;

    setCarregandoComentariosAnteriores(true);
    try {
      const page = (bolha.commentsPage || 1) + 1;
      const res = await api.get(`/bubbles/${id}/comments`, { params: { page } });
      setBolha((prev) => {
        if (!prev || prev._id !== bolha._id) return prev;
        const existingIds = new Set((prev.comments || []).map((comment) => String(comment._id)));
        const olderComments = (res.data.comments || []).filter(
          (comment) => !existingIds.has(String(comment._id))
        );
        return {
          ...prev,
          comments: [...olderComments, ...(prev.comments || [])],
          commentsCount: res.data.commentsCount,
          commentsPage: res.data.page,
          commentsHasMore: res.data.hasMore,
        };
      });
    } catch (err) {
      toast.error(err.response?.data?.message || "Erro ao carregar comentários");
    } finally {
      setCarregandoComentariosAnteriores(false);
    }
  };

  // ============================================================
  // CALCULOS
  // ============================================================
  if (carregando) {
    return (
      <DetailFrame embedded={embedded}>
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          {/* Animacao de entrada na bolha */}
          <div className="relative w-24 h-24">
            <div className="absolute inset-0 rounded-full bg-cyan-400/5 animate-ping" />
            <div className="absolute inset-2 rounded-full border-2 border-cyan-500/30 animate-spin" style={{ animationDuration: "3s" }} />
            <div className="absolute inset-4 rounded-full border border-cyan-400/20 animate-spin" style={{ animationDuration: "5s", animationDirection: "reverse" }} />
            <div className="absolute inset-0 flex items-center justify-center text-3xl animate-bounce">🫧</div>
          </div>
          <p className="text-xs text-slate-500 animate-pulse">Entrando na camara...</p>
        </div>
      </DetailFrame>
    );
  }

  if (erro || !bolha) {
    return (
      <DetailFrame embedded={embedded}>
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <span className="text-6xl animate-float">🌪️</span>
          <p className="text-sm text-slate-500">{erro || "Bolha estourou"}</p>
          <button
            onClick={() => navigate("/feed")}
            className="text-xs text-cyan-400 hover:text-cyan-300 hover:underline transition-colors"
          >
            ← Voltar para o mapa
          </button>
        </div>
      </DetailFrame>
    );
  }

  const likes = bolha?.likes?.length || 0;
  const sopros = bolha?.sopros?.length || 0;
  const conexoes = likes + sopros;
  const tempoRestante = bolha?.expiresAt ? new Date(bolha.expiresAt).getTime() - timeNow : 0;
  const bolhaAtiva = Boolean(bolha && !bolha.diedAt && tempoRestante > 0);
  const vidaPct = Math.max(0, Math.min(1, tempoRestante / (48 * 60 * 60 * 1000)));
  const ehAutor = bolha ? String(bolha.author?._id || bolha.author) === String(user?._id || user?.id) : false;
  const jaCurtiu = bolha?.likes?.includes(user?._id || user?.id) ?? false;
  const jaSoprou = bolha?.sopros?.includes(user?._id || user?.id) ?? false;

  // ============================================================
  // ACOES (COM OPTIONAL CHAINING PARA SEGURANCA)
  // ============================================================
  const handleCurtir = async () => {
    if (!bolha?._id) return; // CORRECAO: Protecao contra objeto indefinido
    try {
      await api.patch(`/bubbles/${bolha._id}/like`);
      await recarregar();
      mostrarMsg(jaCurtiu ? "💔 Like removido" : "❤️ Curtiu! +30 segundos de vida", "sucesso");
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro", "erro");
    }
  };

  const handleSopro = async () => {
    if (!bolha?._id) return; // CORRECAO: Protecao contra objeto indefinido
    try {
      const res = await api.post(`/bubbles/${bolha._id}/sopro`);
      if (res.data.success === true) {
        window.clearTimeout(soproAnimationTimer.current);
        setAnimSopro(true);
        soproAnimationTimer.current = window.setTimeout(() => setAnimSopro(false), 600);
        queryClient.setQueriesData({ queryKey: ['bubbles'] }, (cached) => (
          updateCachedBubbleExpiry(cached, bolha._id, res.data.expiresAt)
        ));
      }
      // 🔥 Atualiza o usuário no AuthContext para refletir o novo saldo no BubbleHUD
      if (refreshUser) await refreshUser().catch(() => {});
      await recarregar();
      mostrarMsg(`🫧 ${res.data.message || "Soprou! +15 min"}`, "sucesso");
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro ao soprar", "erro");
    }
  };

  const handleComentario = async (e) => {
    e.preventDefault();
    if (!comentario.trim() || !bolha?._id) return; // CORRECAO: Protecao contra objeto indefinido
    setComentEnviando(true);
    try {
      const res = await api.post(`/bubbles/${id}/comment`, { text: comentario.trim() });
      setBolha((prev) => prev ? {
        ...prev,
        comments: res.data.comments || prev.comments || [],
        commentsCount: res.data.commentsCount ?? prev.commentsCount ?? 0,
        commentsPage: res.data.commentsPage ?? prev.commentsPage ?? 1,
        commentsHasMore: res.data.commentsHasMore ?? prev.commentsHasMore ?? false,
        hasLeaked: res.data.hasLeaked ?? prev.hasLeaked,
      } : prev);
      setMostrarComents(true);
      await recarregar();
      setComentario("");
      mostrarMsg(`💬 ${res.data.message || "Comentario +30min"}`, "sucesso");
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro ao comentar", "erro");
    } finally {
      setComentEnviando(false);
    }
  };

  const handleReportSubmit = async (event) => {
    event.preventDefault();
    if (!reportTarget || reportSending) return;
    setReportSending(true);
    try {
      await api.post(`/bubbles/${id}/reports`, {
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason,
        details: reportDetails.trim(),
      });
      toast.success("Denúncia enviada para análise.");
      setReportTarget(null);
      setReportDetails("");
    } catch (error) {
      toast.error(error.response?.data?.message || "Não foi possível enviar a denúncia.");
    } finally {
      setReportSending(false);
    }
  };

  return (
    <DetailFrame embedded={embedded}>
      {/* Efeito de fundo - como se estivesse dentro da bolha */}
      <div className="bubble-detail relative space-y-5">

        {/* ===== MENSAGEM FLUTUANTE ===== */}
        {msg.texto && (
          <div className={`rounded-full px-5 py-2.5 text-xs font-bold text-center backdrop-blur-xl shadow-lg ${
            msg.tipo === "erro"
              ? "bg-rose-500/20 border border-rose-400/30 text-rose-300 shadow-rose-500/10"
              : msg.tipo === "sucesso"
              ? "bg-lime-500/20 border border-lime-400/30 text-lime-300 shadow-lime-500/10"
              : "bg-cyan-500/20 border border-cyan-400/30 text-cyan-300 shadow-cyan-500/10"
          }`}>
            {msg.texto}
          </div>
        )}

        {/* ===== CABECALHO FLUTUANTE ===== */}
        <div className="bubble-detail__header flex items-center justify-between px-1">
          <button
            onClick={() => embedded
              ? navigate(-1)
              : location.state?.fromBubble
              ? navigate(`/bubble/${location.state.fromBubble}`)
              : location.state?.fromExplore
                ? navigate(location.state.fromExplore.path, { state: { restoreExploreScrollY: location.state.fromExplore.scrollY } })
                : navigate("/feed")}
            title={location.state?.fromBubbleTitle ? `Voltar para: ${location.state.fromBubbleTitle}` : undefined}
            className="bubble-detail__back inline-flex min-h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-4 text-sm font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {embedded ? "Voltar ao mapa" : location.state?.fromBubble ? "Voltar à conversa anterior" : location.state?.fromExplore ? "Voltar para Explorar" : "Voltar ao mapa"}
          </button>

          <div className="bubble-detail__header-actions flex items-center gap-2">
            <span className="bubble-detail__connections">{conexoes} {conexoes === 1 ? "conexão" : "conexões"}</span>

            {bolha.hasLeaked && (
              <span className="bubble-detail__leaked">
                <Share2 size={13} aria-hidden="true" /> Vazou para outros temas
              </span>
            )}

            {ehAutor && (
              <button
                onClick={async () => {
                  if (!bolha?._id) return; // CORRECAO: Protecao contra objeto indefinido
                  if (!window.confirm("Tem certeza que deseja excluir esta bolha? Esta ação não pode ser desfeita.")) return;
                  try {
                    await api.delete(`/bubbles/${bolha._id}`);
                    navigate("/feed");
                  } catch {
                    mostrarMsg("Erro ao excluir", "erro");
                  }
                }}
                className="bubble-detail__delete"
                aria-label="Excluir bolha"
                title="Excluir bolha"
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* ===== CAMARA DO PENSAMENTO ===== */}
        <article className={`bubble-detail__hero${animSopro ? " is-sopro-confirmed" : ""}`}>

          {/* CONTEUDO CENTRAL - O PENSAMENTO */}
          <div className="bubble-detail__hero-content">
            {bolha?.subject && bolha.subject !== "Geral" && (
              <span className="bubble-detail__tag">{bolha.subject}</span>
            )}
            <h1 className="bubble-detail__title">
              {bolha?.title || "..."}
            </h1>

            {bolha?.mediaUrl && !mediaLoadError && (
              <figure className="bubble-detail__media">
                <img
                  src={bolha.mediaUrl}
                  alt="Imagem anexada à conversa"
                  loading="lazy"
                  decoding="async"
                  onError={() => setMediaLoadError(true)}
                  className="mx-auto max-h-[min(68vh,44rem)] w-full object-contain"
                />
              </figure>
            )}

            {bolha?.content && (
              <p className="bubble-detail__copy">{bolha.content}</p>
            )}

            <div className="bubble-detail__author-row">
              <button
                onClick={() => navigate(`/profile/${bolha.author?.username}`)}
                className="bubble-detail__author"
              >
                <span className="bubble-detail__avatar">
                  {(bolha.author?.username || "A").charAt(0).toUpperCase()}
                </span>
                <span>
                  @{bolha.author?.username || "anonimo"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setReportTarget({ type: "bubble" })}
                className="bubble-detail__report"
              >
                Denunciar
              </button>
            </div>

            {/* Tempo de vida */}
            <div className="bubble-detail__life">
              <div className="bubble-detail__life-label">
                <Clock3 size={15} aria-hidden="true" />
                <span className={tempoRestante < 3600000 ? "text-orange-200" : ""}>
                  {tempoRestante > 0
                  ? `${Math.floor(tempoRestante / 3600000)}h ${Math.floor((tempoRestante % 3600000) / 60000)}m restante`
                  : "Expirada"}
                </span>
                {tempoRestante > 0 && <span>{Math.round(vidaPct * 100)}% de vida</span>}
              </div>
            </div>

            {/* Barra de vida - ORGANICA */}
            {tempoRestante > 0 && (
              <div className="bubble-detail__life-bar">
                <div className="relative h-1.5 rounded-full bg-black/40 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-1000 ${
                      vidaPct < 0.15 ? "bg-gradient-to-r from-rose-400 to-orange-400" : vidaPct < 0.35 ? "bg-gradient-to-r from-orange-400 to-amber-400" : "bg-gradient-to-r from-slate-400 to-slate-500"
                    }`}
                    style={{ width: `${Math.max(3, vidaPct * 100)}%` }}
                  />
                  {/* Brilho na barra */}
                  <div
                    className="absolute top-0 bottom-0 w-6 bg-white/10 blur-sm rounded-full"
                    style={{
                      left: `${Math.max(3, vidaPct * 100)}%`,
                      animation: "pulse 2s ease-in-out infinite",
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* ORBE DE ACOES - flutuando */}
          <div className="bubble-detail__engagement">
            <div className="bubble-detail__actions">
              <button
                onClick={handleCurtir}
                disabled={!bolhaAtiva}
                aria-pressed={jaCurtiu}
                className={`bubble-detail__action ${jaCurtiu ? "is-active" : ""}`}
              >
                <Heart size={16} aria-hidden="true" />
                <span>Curtir</span>
                <span>{likes}</span>
              </button>

              <button
                onClick={handleSopro}
                disabled={!bolhaAtiva}
                aria-pressed={jaSoprou}
                className={`bubble-detail__action ${jaSoprou ? "is-active" : ""} ${animSopro ? "is-animating" : ""}`}
              >
                <Wind size={16} aria-hidden="true" />
                <span>Penso assim</span>
                <span>{sopros}</span>
              </button>

              <button
                onClick={() => setMostrarComents(!mostrarComents)}
                aria-expanded={mostrarComents}
                className={`bubble-detail__action ${mostrarComents ? "is-active" : ""}`}
              >
                <MessageCircle size={16} aria-hidden="true" />
                <span>Comentários</span>
                <span>{bolha.commentsCount ?? bolha.comments?.length ?? 0}</span>
              </button>
            </div>

            <form onSubmit={handleComentario} className="bubble-detail__comment-form">
              <input
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="Escreva um comentário… (+30 min de conversa)"
                disabled={!bolhaAtiva}
                aria-label="Escreva um comentário"
              />
              <button
                type="submit"
                disabled={!bolhaAtiva || !comentario.trim() || comentEnviando}
                className="bubble-detail__comment-submit"
              >
                {comentEnviando ? "Enviando…" : "Comentar"}
              </button>
            </form>
          </div>

          {mostrarComents && (
            <section className="bubble-detail__comments" aria-label="Comentários da conversa">
              <div className="bubble-detail__section-heading">
                <div>
                  <h2>Comentários</h2>
                  <p>Continue a conversa com uma ideia sua.</p>
                </div>
                <span>{bolha.commentsCount ?? bolha.comments?.length ?? 0}</span>
              </div>
              {bolha.commentsHasMore && (
                <button
                  type="button"
                  onClick={carregarComentariosAnteriores}
                  disabled={carregandoComentariosAnteriores}
                  className="bubble-detail__load-comments"
                >
                  {carregandoComentariosAnteriores ? "Carregando..." : "Carregar comentários anteriores"}
                </button>
              )}
              {bolha.comments?.length ? (
                bolha.comments.map((c) => (
                  <article key={c._id || c.createdAt} className="bubble-detail__comment">
                    <div className="bubble-detail__comment-avatar">
                      {(c.username || c.author?.username || "A").charAt(0).toUpperCase()}
                    </div>
                    <div className="bubble-detail__comment-body">
                      <div className="bubble-detail__comment-meta">
                        <span
                          className="cursor-pointer"
                          onClick={() => navigate(`/profile/${c.username || c.author?.username}`)}
                        >
                          @{c.username || c.author?.username || "anonimo"}
                        </span>
                        {c.createdAt && (
                          <span>
                            {new Date(c.createdAt).toLocaleTimeString()}
                          </span>
                        )}
                      </div>
                      <p>{c.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReportTarget({ type: "comment", id: c._id })}
                      className="bubble-detail__comment-report"
                    >
                      Denunciar
                    </button>
                  </article>
                ))
              ) : (
                <p className="bubble-detail__empty-comments">Ainda não há comentários. Seja a primeira pessoa a responder.</p>
              )}
            </section>
          )}
        </article>

      </div>
      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleReportSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-dialog-title"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="report-dialog-title" className="font-bold text-white">Denunciar {reportTarget.type === "comment" ? "comentário" : "bolha"}</h2>
                <p className="mt-1 text-xs text-slate-400">A denúncia é privada e será analisada pela equipe de moderação.</p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Fechar denúncia"
              >
                ✕
              </button>
            </div>
            <label className="block text-xs text-slate-300">
              Motivo
              <select
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                {REPORT_REASONS.map((reason) => (
                  <option key={reason.value} value={reason.value}>{reason.label}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-300">
              Detalhes (opcional)
              <textarea
                value={reportDetails}
                onChange={(event) => setReportDetails(event.target.value)}
                maxLength={500}
                rows={3}
                className="mt-2 w-full resize-none rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-full border border-white/10 px-4 py-2 text-xs text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={reportSending}
                className="rounded-full bg-rose-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {reportSending ? "Enviando..." : "Enviar denúncia"}
              </button>
            </div>
          </form>
        </div>
      )}
    </DetailFrame>
  );
}
