import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Clock3, Heart, MessageCircle, RefreshCw, TrendingUp, Wind } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import { classifyBubbleCategory } from '../utils/bubbleCategories';

const TIME_FRAMES = [
  { id: 'hour', label: 'Última hora' },
  { id: 'day', label: 'Hoje' },
  { id: 'week', label: 'Esta semana' },
];
const PERIOD_MS = { hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000, week: 7 * 24 * 60 * 60 * 1000 };
const REFRESH_INTERVAL = 60_000;

const getScore = (bubble) => (
  (bubble.likes?.length || 0)
  + (bubble.commentsCount ?? bubble.comments?.length ?? 0) * 3
  + (bubble.sopros?.length || 0) * 4
  - (bubble.dislikes?.length || 0) * 2
);

const formatTimeAgo = (dateValue) => {
  const elapsed = Math.max(0, Date.now() - new Date(dateValue).getTime());
  if (elapsed < 60_000) return 'agora';
  if (elapsed < 3_600_000) return `há ${Math.floor(elapsed / 60_000)} min`;
  if (elapsed < 86_400_000) return `há ${Math.floor(elapsed / 3_600_000)} h`;
  return `há ${Math.floor(elapsed / 86_400_000)} d`;
};

export default function Trending() {
  const navigate = useNavigate();
  const [bubbles, setBubbles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [timeFrame, setTimeFrame] = useState('day');

  const fetchTrending = useCallback(async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const [leakedRes, allRes] = await Promise.all([
        api.get('/bubbles/leaked?limit=20'),
        api.get('/bubbles?limit=50'),
      ]);
      const unique = new Map();
      [...(leakedRes.data.leaks || []), ...(allRes.data.bubbles || [])].forEach((bubble) => unique.set(bubble._id, bubble));
      const cutoff = Date.now() - PERIOD_MS[timeFrame];
      const current = [...unique.values()]
        .filter((bubble) => {
          const activeAt = new Date(bubble.updatedAt || bubble.createdAt).getTime();
          return Number.isFinite(activeAt) && activeAt >= cutoff;
        })
        .map((bubble) => ({ ...bubble, score: getScore(bubble) }))
        .sort((a, b) => b.score - a.score || new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
        .slice(0, 15);
      setBubbles(current);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [timeFrame]);

  useEffect(() => {
    fetchTrending();
    const interval = setInterval(() => fetchTrending({ quiet: true }), REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchTrending]);

  return (
    <BubbleHUD>
      <div className="trend-page">
        <section className="trend-intro" aria-labelledby="trend-title">
          <div className="trend-intro__copy">
            <div className="trend-intro__eyebrow"><TrendingUp size={15} aria-hidden="true" /> SINAIS DA REDE</div>
            <h1 id="trend-title">Conversas em movimento</h1>
            <p>Veja quais ideias estão reunindo mais gente e cruzando novas bolhas.</p>
          </div>
          <button type="button" onClick={() => fetchTrending({ quiet: true })} disabled={refreshing || loading} className="trend-refresh" aria-label={refreshing ? 'Atualizando assuntos em alta' : 'Atualizar assuntos em alta'}>
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{refreshing ? 'Atualizando' : 'Atualizar'}</span>
          </button>
        </section>

        <section className="trend-controls" aria-label="Período das conversas">
          <div className="trend-controls__label"><Clock3 size={15} aria-hidden="true" /> Período</div>
          <div className="trend-tabs" role="group" aria-label="Escolha um período">
            {TIME_FRAMES.map((tab) => (
              <button key={tab.id} type="button" onClick={() => setTimeFrame(tab.id)} aria-pressed={timeFrame === tab.id} className={timeFrame === tab.id ? 'trend-tab trend-tab--active' : 'trend-tab'}>
                {tab.label}
              </button>
            ))}
          </div>
          <span className="trend-results-count">{loading ? 'Buscando conversas' : `${bubbles.length} ${bubbles.length === 1 ? 'conversa' : 'conversas'}`}</span>
        </section>

        {loading ? (
          <div className="trend-state" role="status"><span className="trend-state__spinner" /><p>Encontrando conversas ativas…</p></div>
        ) : loadError ? (
          <div className="trend-state" role="alert">
            <p>Não foi possível carregar as tendências.</p>
            <button type="button" onClick={fetchTrending} className="trend-retry">Tentar novamente</button>
          </div>
        ) : bubbles.length === 0 ? (
          <div className="trend-state">
            <TrendingUp size={26} strokeWidth={1.4} aria-hidden="true" />
            <h2>A conversa ainda está começando</h2>
            <p>Quando uma ideia ganhar participação neste período, ela aparece aqui.</p>
            <button type="button" onClick={() => navigate('/feed')} className="trend-retry">Voltar ao mapa</button>
          </div>
        ) : (
          <ol className="trend-list" aria-label="Conversas em movimento, ordenadas por atividade">
            {bubbles.map((bubble, index) => {
              const comments = bubble.commentsCount ?? bubble.comments?.length ?? 0;
              const likes = bubble.likes?.length || 0;
              const sopros = bubble.sopros?.length || 0;
              const category = classifyBubbleCategory(bubble);
              const activityTime = bubble.updatedAt || bubble.createdAt;
              return (
                <li key={bubble._id} className="trend-item">
                  <span className={`trend-rank${index < 3 ? ' trend-rank--top' : ''}`} aria-label={`Posição ${index + 1}`}>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="trend-item__body">
                    <div className="trend-item__meta">
                      <span className="trend-topic">{category.label}</span>
                      {bubble.isLeaked && <span className="trend-leaked">Vazou para outros temas</span>}
                      {!bubble.isLeaked && bubble.score >= 10 && <span className="trend-rising">Ganhando força</span>}
                      <span className="trend-time">{formatTimeAgo(activityTime)}</span>
                    </div>
                    <button type="button" className="trend-item__open" onClick={() => navigate(`/bubble/${bubble._id}`)}>
                      <span className="trend-item__title">{bubble.title || 'Conversa sem título'}</span>
                      <span className="trend-item__excerpt">{bubble.content}</span>
                      <ArrowUpRight size={17} aria-hidden="true" />
                    </button>
                    <div className="trend-item__footer">
                      <button type="button" className="trend-author" onClick={() => bubble.author?.username && navigate(`/profile/${bubble.author.username}`)}>
                        @{bubble.author?.username || 'anonimo'}
                      </button>
                      <div className="trend-metrics" aria-label="Atividade da conversa">
                        <span title="Curtidas"><Heart size={14} aria-hidden="true" /> {likes}</span>
                        <span title="Comentários"><MessageCircle size={14} aria-hidden="true" /> {comments}</span>
                        <span title="Sopros"><Wind size={14} aria-hidden="true" /> {sopros}</span>
                        <span className="trend-score">{bubble.score} pontos</span>
                      </div>
                    </div>
                    {!bubble.isLeaked && bubble.score >= 8 && (
                      <div className="trend-progress" aria-label={`${Math.min(bubble.score, 12)} de 12 pontos de atividade`}>
                        <span style={{ width: `${Math.min((bubble.score / 12) * 100, 100)}%` }} />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {!loading && !loadError && bubbles.length > 0 && <p className="trend-footnote">A lista é atualizada automaticamente a cada minuto.</p>}
      </div>
    </BubbleHUD>
  );
}
