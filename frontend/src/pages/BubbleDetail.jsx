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

import { Fragment, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import ConversationScene from "../components/ConversationScene";
import useAuth from "../hooks/useAuth";
import TimeContext from "../contexts/TimeContextValue";
import useToast from "../hooks/useToast";
import { useBubbleEvents } from "../hooks/useBubbleEvents";
import api from "../services/api";
import { updateCachedBubbleExpiry } from "../utils/bubbleLife";
import useSceneFeedback, { isConfirmedLike } from "../hooks/useSceneFeedback";

const REPORT_REASONS = [
  { value: "spam", label: "Spam ou publicidade" },
  { value: "harassment", label: "Assédio" },
  { value: "hate", label: "Discurso de ódio" },
  { value: "violence", label: "Violência" },
  { value: "sexual", label: "Conteúdo sexual" },
  { value: "other", label: "Outro motivo" },
];

function DetailFrame({ children }) {
  return <Fragment>{children}</Fragment>;
}

export default function BubbleDetail({ embedded = false }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const { timeNow } = useContext(TimeContext);

  const [bolha, setBolha] = useState(null);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState({ texto: "", tipo: "" });
  const [comentEnviando, setComentEnviando] = useState(false);
  const { feedback, gain, announcement, getVisit, trigger, cancelLike, showGain } = useSceneFeedback(id);
  const queryClient = useQueryClient();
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

  useEffect(() => {
    if (!bolha?.expiresAt) return undefined;
    const deadline = new Date(bolha.expiresAt).getTime();
    const expire = () => {
      setBolha(null);
      navigate('/feed?notice=bubble-expired', { replace: true });
    };
    const check = () => { if (Date.now() >= deadline) expire(); };
    const timer = setTimeout(expire, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [bolha?.expiresAt, navigate]);

  // Recarrega dados completos do servidor (usado apenas em ações do usuário)
  const recarregar = async () => {
    try {
      const res = await api.get(`/bubbles/${id}`);
      setBolha(res.data.bubble);
    } catch {
      // Erro silenciado — bolha pode ter expirado entre o clique e a requisição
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

  if (bolha?.diedAt || (bolha?.expiresAt && new Date(bolha.expiresAt).getTime() <= timeNow)) return null;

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
      const visit = getVisit();
      const result = await api.patch(`/bubbles/${bolha._id}/like`);
      if (isConfirmedLike(result.data)) {
        trigger("like", visit);
        showGain("like", result.data.lifetimeAddedMs, visit);
      }
      else if (result.data?.message === "Like removido.") cancelLike(visit);
      await recarregar();
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro", "erro");
    }
  };

  const handleSopro = async () => {
    if (!bolha?._id) return; // CORRECAO: Protecao contra objeto indefinido
    try {
      const visit = getVisit();
      const res = await api.post(`/bubbles/${bolha._id}/sopro`);
      if (res.data.success === true) {
        trigger("breath", visit);
        showGain("breath", res.data.lifetimeAddedMs, visit);
        queryClient.setQueriesData({ queryKey: ['bubbles'] }, (cached) => (
          updateCachedBubbleExpiry(cached, bolha._id, res.data.expiresAt)
        ));
      }
      // 🔥 Atualiza o usuário no AuthContext para refletir o novo saldo no BubbleHUD
      if (refreshUser) await refreshUser().catch(() => {});
      await recarregar();
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro ao soprar", "erro");
    }
  };

  const handleComentario = async (text, parentCommentId) => {
    if (!text.trim() || !bolha?._id) return false;
    setComentEnviando(true);
    try {
      const res = await api.post("/bubbles/" + id + "/comment", { text: text.trim(), ...(parentCommentId ? { parentCommentId } : {}) });
      await recarregar();
      mostrarMsg(res.data.message || "Comentário adicionado! +1 minuto de vida.", "sucesso");
      return true;
    } catch (err) {
      mostrarMsg(err.response?.data?.message || "Erro ao comentar", "erro");
      return false;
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
      <ConversationScene
        bubble={bolha}
        active={bolhaAtiva}
        lifePct={vidaPct}
        timeLabel={tempoRestante > 0 ? Math.floor(tempoRestante / 3600000) + "h " + Math.floor((tempoRestante % 3600000) / 60000) + "m restantes" : "Expirada"}
        author={bolha.author?.username}
        likes={likes}
        sopros={sopros}
        liked={jaCurtiu}
        breathed={jaSoprou}
        feedback={feedback}
        gain={gain}
        announcement={announcement}
        isAuthor={ehAutor}
        mediaLoadError={mediaLoadError}
        onMediaError={() => setMediaLoadError(true)}
        onLike={handleCurtir}
        onSopro={handleSopro}
        onDelete={async () => {
          if (!window.confirm("Tem certeza que deseja excluir esta bolha? Esta ação não pode ser desfeita.")) return;
          try {
            await api.delete("/bubbles/" + bolha._id);
            navigate("/feed");
          } catch { mostrarMsg("Erro ao excluir", "erro"); }
        }}
        onReport={(commentId) => setReportTarget(commentId ? { type: "comment", id: commentId } : { type: "bubble" })}
        onComment={handleComentario}
        submitting={comentEnviando}
        message={msg}
      />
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
