import { useCallback, useEffect, useState } from 'react';
import BubbleHUD from '../components/BubbleHUD';
import useAuth from '../hooks/useAuth';
import api from '../services/api';
import AdminDirectMessageReview from '../components/AdminDirectMessageReview';

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pendentes' },
  { value: 'in_review', label: 'Em análise' },
  { value: 'resolved', label: 'Resolvidas' },
  { value: 'dismissed', label: 'Descartadas' },
];

const REASON_LABELS = {
  spam: 'Spam',
  harassment: 'Assédio',
  hate: 'Discurso de ódio',
  violence: 'Violência',
  sexual: 'Conteúdo sexual',
  other: 'Outro',
};

export default function Moderation() {
  const { user } = useAuth();
  const [status, setStatus] = useState('pending');
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/moderation/reports', { params: { status } });
      setReports(response.data.reports || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível carregar as denúncias.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const updateReport = async (reportId, nextStatus, action) => {
    setSavingId(reportId);
    setError('');
    try {
      await api.patch(`/moderation/reports/${reportId}`, {
        status: nextStatus,
        ...(action ? { action } : {}),
      });
      await fetchReports();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível atualizar a denúncia.');
    } finally {
      setSavingId(null);
    }
  };

  if (user?.role !== 'admin') {
    return (
      <BubbleHUD>
        <section className="rounded-3xl border border-rose-500/20 bg-slate-900/70 p-8 text-center">
          <h1 className="text-xl font-bold text-white">Área restrita</h1>
          <p className="mt-2 text-sm text-slate-400">A fila de moderação está disponível apenas para administradores.</p>
        </section>
      </BubbleHUD>
    );
  }

  return (
    <BubbleHUD>
      <main className="mx-auto max-w-3xl space-y-5 pb-10">
        <AdminDirectMessageReview />
        <header className="glass-card p-6">
          <h1 className="section-heading">🛡️ Moderação</h1>
          <p className="section-description mt-2">Denúncias são privadas e visíveis somente à equipe administrativa.</p>
          <label className="mt-5 block text-sm text-slate-300">
            Fila
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </header>

        {error && (
          <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-950/40 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <p className="rounded-2xl bg-slate-900/60 p-8 text-center text-slate-400">Carregando denúncias...</p>
        ) : reports.length === 0 ? (
          <p className="rounded-2xl bg-slate-900/60 p-8 text-center text-slate-400">Nenhuma denúncia nesta fila.</p>
        ) : reports.map((report) => (
          <article key={report._id} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="rounded-full bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-200">
                  {REASON_LABELS[report.reason] || report.reason}
                </span>
                <span className="ml-2 text-xs text-slate-500">
                  {report.targetType === 'comment' ? 'Comentário' : 'Bolha'}
                </span>
              </div>
              <time className="text-xs text-slate-500" dateTime={report.createdAt}>
                {new Date(report.createdAt).toLocaleString()}
              </time>
            </div>

            {report.targetTitle && <h2 className="font-semibold text-white">{report.targetTitle}</h2>}
            <blockquote className="whitespace-pre-wrap rounded-xl bg-black/20 p-4 text-sm text-slate-300">
              {report.targetContent}
            </blockquote>
            {report.details && <p className="text-sm text-slate-400">Detalhes: {report.details}</p>}
            <p className="text-xs text-slate-500">
              Denunciado por @{report.reporter?.username || 'usuário'} · conteúdo de @{report.targetAuthor?.username || 'usuário'}
            </p>

            <div className="flex flex-wrap gap-2 border-t border-white/5 pt-4">
              <button
                type="button"
                disabled={savingId === report._id}
                onClick={() => updateReport(
                  report._id,
                  'resolved',
                  report.moderationAction === 'hide' ? 'restore' : 'hide'
                )}
                className="rounded-full border border-amber-400/30 px-3 py-2 text-xs text-amber-100 hover:border-amber-300 disabled:opacity-50"
              >
                {savingId === report._id
                  ? 'Salvando...'
                  : report.moderationAction === 'hide'
                    ? 'Restaurar conteúdo'
                    : 'Ocultar conteúdo'}
              </button>
              {STATUS_OPTIONS.filter((option) => option.value !== status).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  disabled={savingId === report._id}
                  onClick={() => updateReport(report._id, option.value)}
                  className="rounded-full border border-white/10 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400/40 disabled:opacity-50"
                >
                  {savingId === report._id ? 'Salvando...' : option.label}
                </button>
              ))}
            </div>
          </article>
        ))}
      </main>
    </BubbleHUD>
  );
}
