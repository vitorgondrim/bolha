import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Building2, CircleCheck, Sparkles } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import VerifiedBadge from '../components/VerifiedBadge';
import useAuth from '../hooks/useAuth';
import api from '../services/api';

const STATUS_LABELS = {
  pending: 'Aguardando confirmação do pagamento',
  authorized: 'Assinatura ativa',
  paused: 'Assinatura pausada',
  cancelled: 'Assinatura cancelada',
  rejected: 'Pagamento recusado',
  expired: 'Assinatura expirada',
  failed: 'Pagamento não iniciado',
};

const formatDate = (value) => (
  value ? new Date(value).toLocaleDateString('pt-BR') : null
);

export default function Verification({ embedded = false }) {
  const { user, refreshUser } = useAuth();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processingPlan, setProcessingPlan] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const response = await api.get('/verification/status');
      setStatus(response.data);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível carregar sua verificação.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (status?.subscription?.status !== 'pending') return undefined;
    const intervalId = window.setInterval(fetchStatus, 15000);
    return () => window.clearInterval(intervalId);
  }, [fetchStatus, status?.subscription?.status]);

  const startCheckout = async (plan) => {
    setProcessingPlan(plan);
    setError('');
    setNotice('');
    try {
      const response = await api.post('/verification/checkout', { plan });
      window.location.assign(response.data.checkoutUrl);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível iniciar o pagamento.');
    } finally {
      setProcessingPlan('');
    }
  };

  const cancelSubscription = async () => {
    if (!window.confirm('Deseja cancelar a renovação? O acesso permanece até o fim do período já pago, se houver.')) return;
    setCancelling(true);
    setError('');
    setNotice('');
    try {
      const response = await api.post('/verification/cancel');
      setNotice(response.data.message || 'Assinatura cancelada.');
      await fetchStatus();
      if (refreshUser) await refreshUser();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível cancelar a assinatura.');
    } finally {
      setCancelling(false);
    }
  };

  const verificationTypes = status?.verificationTypes || user?.verificationTypes || [];
  const score = status?.popularityScore || 0;
  const threshold = status?.popularityThreshold || 1000;
  const progress = Math.min(100, (score / threshold) * 100);
  const subscription = status?.subscription;

  if (embedded) {
    return (
      <section className="space-y-5 rounded-2xl border border-[#314138] bg-[#151e19] p-5 sm:p-6" role="tabpanel" aria-label="Assinatura verificada">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#91b49d]/10 text-[#a7c8b7]"><BadgeCheck size={20} aria-hidden="true" /></div>
          <div>
            <h2 className="text-lg font-bold text-[#edf2ed]">Assinatura verificada</h2>
            <p className="mt-1 text-sm leading-5 text-[#a3b1a8]">Selo ativo enquanto a assinatura estiver autorizada. A confirmação é feita pelo Mercado Pago.</p>
          </div>
        </div>

        <ul className="grid gap-2 rounded-xl border border-[#2e3a33] bg-[#101715]/60 p-4 text-sm text-[#c3cec5] sm:grid-cols-2">
          <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> GIF no avatar e na capa</li>
          <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> 1 sopro extra por dia (4 no total)</li>
          <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> Selo de assinante no perfil</li>
          <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> Moldura discreta no avatar</li>
        </ul>

        {(error || notice) && (
          <div role={error ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm ${error ? 'border-rose-500/30 bg-rose-950/40 text-rose-200' : 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'}`}>
            {error || notice}
          </div>
        )}

        {subscription && (
          <div className="rounded-xl border border-[#2e3a33] bg-[#101715]/70 p-4 text-sm">
            <p className="font-medium text-[#edf2ed]">{STATUS_LABELS[subscription.status] || 'Status da assinatura atualizado'}</p>
            <p className="mt-1 text-[#89978e]">
              Plano {subscription.plan === 'annual' ? 'anual' : 'mensal'}
              {subscription.nextPaymentDate && (subscription.status === 'cancelled' ? ` · acesso até ${formatDate(subscription.nextPaymentDate)}` : ` · próxima cobrança ${formatDate(subscription.nextPaymentDate)}`)}
            </p>
            {subscription.status === 'authorized' && (
              <button type="button" disabled={cancelling} onClick={cancelSubscription} className="mt-3 rounded-lg border border-rose-400/30 px-3 py-2 text-xs text-rose-200 hover:bg-rose-400/10 disabled:opacity-50">
                {cancelling ? 'Cancelando...' : 'Cancelar renovação'}
              </button>
            )}
            {subscription.status === 'pending' && (
              <button type="button" onClick={fetchStatus} className="mt-3 rounded-lg border border-[#43564a] px-3 py-2 text-xs text-[#dce6dd] hover:bg-[#202c25]">Atualizar status</button>
            )}
          </div>
        )}

        {subscription?.status !== 'authorized' && (
          <div>
            <div className="mb-3">
              <h3 className="font-semibold text-[#edf2ed]">Escolha seu plano</h3>
              <p className="mt-1 text-xs text-[#89978e]">Confira a cobrança antes de confirmar no Mercado Pago.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <article className="rounded-xl border border-[#2e3a33] bg-[#101715]/60 p-4">
                <h4 className="font-semibold text-[#edf2ed]">Mensal</h4>
                <p className="mt-2 text-2xl font-bold text-[#edf2ed]">R$ 9,90<span className="text-sm font-normal text-[#89978e]"> / mês</span></p>
                <button type="button" disabled={loading || Boolean(processingPlan)} onClick={() => startCheckout('monthly')} className="mt-4 min-h-11 w-full rounded-xl bg-[#91b49d] px-4 py-2.5 text-sm font-bold text-[#101715] hover:bg-[#a7c8b7] disabled:opacity-50">
                  {processingPlan === 'monthly' ? 'Conectando...' : 'Assinar mensal'}
                </button>
              </article>
              <article className="rounded-xl border border-[#91b49d]/40 bg-[#1b2921] p-4">
                <div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-[#edf2ed]">Anual</h4><span className="rounded-full bg-[#91b49d]/10 px-2 py-1 text-[10px] font-semibold text-[#c3d7c8]">2 meses de economia</span></div>
                <p className="mt-2 text-2xl font-bold text-[#edf2ed]">R$ 99,00<span className="text-sm font-normal text-[#89978e]"> / ano</span></p>
                <button type="button" disabled={loading || Boolean(processingPlan)} onClick={() => startCheckout('annual')} className="mt-4 min-h-11 w-full rounded-xl bg-[#91b49d] px-4 py-2.5 text-sm font-bold text-[#101715] hover:bg-[#a7c8b7] disabled:opacity-50">
                  {processingPlan === 'annual' ? 'Conectando...' : 'Assinar anual'}
                </button>
              </article>
            </div>
            <p className="mt-3 text-xs leading-5 text-[#89978e]">O plano anual equivale a R$ 8,25 por mês, com cobrança única a cada 12 meses.</p>
          </div>
        )}
        {user?.role === 'admin' && (
          <Link to="/admin/verifications" className="inline-flex text-xs font-medium text-[#a7c8b7] hover:text-[#c3d7c8]">
            Gerenciar selos da comunidade
          </Link>
        )}
      </section>
    );
  }

  return (
    <BubbleHUD>
      <main className="mx-auto w-full max-w-5xl space-y-5 pb-12">
        <header className="overflow-hidden rounded-3xl border border-[#314138] bg-gradient-to-br from-[#1c2a21] via-[#151e19] to-[#151e19] p-5 sm:p-7">
          <div className="flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-[#91b49d]/20 bg-[#91b49d]/10 text-[#a7c8b7]">
              <BadgeCheck aria-hidden="true" size={24} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#91b49d]">Loja Bolha · Verificação</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#edf2ed] sm:text-3xl">Escolha como obter seu selo</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#a3b1a8]">
                O selo Popular é conquistado pela atividade. A assinatura verificada é opcional e cobrada conforme o plano escolhido.
              </p>
            </div>
          </div>
          {verificationTypes.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-sky-400/20 bg-sky-400/5 p-3">
              <span className="text-sm text-[#c3cec5]">Seus selos:</span>
              <VerifiedBadge verificationTypes={verificationTypes} />
            </div>
          )}
        </header>

        {(error || notice) && (
          <div
            role={error ? 'alert' : 'status'}
            className={`rounded-2xl border p-4 text-sm ${
              error
                ? 'border-rose-500/30 bg-rose-950/40 text-rose-200'
                : 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
            }`}
          >
            {error || notice}
          </div>
        )}

        <section className="rounded-2xl border border-[#2e3a33] bg-[#151e19] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <Sparkles aria-hidden="true" className="text-[#a7c8b7]" size={20} />
            <h2 className="text-lg font-semibold text-[#edf2ed]">Popular · conquistado com a comunidade</h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#a3b1a8]">
            Cada seguidor vale 1 ponto e cada vazamento viralizado vale 1 ponto. O selo é concedido
            automaticamente ao alcançar {threshold.toLocaleString('pt-BR')} pontos.
          </p>
          <div className="mt-5 flex items-center justify-between text-sm">
            <span className="text-[#a3b1a8]">Sua pontuação</span>
            <strong className="text-[#edf2ed]">{score.toLocaleString('pt-BR')} / {threshold.toLocaleString('pt-BR')}</strong>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-[#26332b]"
            role="progressbar"
            aria-label="Progresso para o selo Popular"
            aria-valuemin={0}
            aria-valuemax={threshold}
            aria-valuenow={Math.min(score, threshold)}
          >
            <div className="h-full rounded-full bg-[#91b49d] transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          {verificationTypes.includes('popular') && (
            <p className="mt-3 flex items-center gap-2 text-sm text-emerald-300">
              <CircleCheck size={16} aria-hidden="true" /> Você já atingiu o critério Popular.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-[#314138] bg-[#151e19] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <BadgeCheck aria-hidden="true" className="text-[#a7c8b7]" size={20} />
            <h2 className="text-lg font-semibold text-[#edf2ed]">Verificado por assinatura</h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#a3b1a8]">
            Selo ativo enquanto a assinatura estiver autorizada no Mercado Pago. A confirmação
            acontece no servidor; voltar do checkout, sozinho, não ativa o selo.
          </p>
          <ul className="mt-4 grid gap-2 text-sm text-[#c3cec5] sm:grid-cols-2">
            <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> Avatar e capa com GIF animado</li>
            <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> 4 sopros gratuitos por dia</li>
            <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> Selo de assinante no perfil</li>
            <li className="flex items-center gap-2"><CircleCheck size={15} className="shrink-0 text-[#91b49d]" aria-hidden="true" /> Destaque visual discreto no avatar</li>
          </ul>
          {subscription && (
            <div className="mt-4 rounded-xl border border-[#2e3a33] bg-[#101715]/70 p-4 text-sm">
              <p className="font-medium text-[#edf2ed]">
                {STATUS_LABELS[subscription.status] || 'Status da assinatura atualizado'}
              </p>
              <p className="mt-1 text-[#89978e]">
                Plano {subscription.plan === 'annual' ? 'anual' : 'mensal'}
                {subscription.nextPaymentDate && (
                  subscription.status === 'cancelled'
                    ? ` · acesso até ${formatDate(subscription.nextPaymentDate)}`
                    : ` · próxima cobrança ${formatDate(subscription.nextPaymentDate)}`
                )}
              </p>
              {subscription.status === 'authorized' && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={cancelSubscription}
                  className="mt-3 rounded-lg border border-rose-400/30 px-3 py-2 text-xs text-rose-200 hover:bg-rose-400/10 disabled:opacity-50"
                >
                  {cancelling ? 'Cancelando...' : 'Cancelar renovação'}
                </button>
              )}
              {subscription.status === 'pending' && (
                <button
                  type="button"
                  onClick={fetchStatus}
                  className="mt-3 rounded-lg border border-[#43564a] px-3 py-2 text-xs text-[#dce6dd] hover:bg-[#202c25]"
                >
                  Atualizar status
                </button>
              )}
            </div>
          )}
          {subscription?.status !== 'authorized' && (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <article className="rounded-2xl border border-[#2e3a33] bg-[#101715]/60 p-5">
                <h3 className="font-semibold text-[#edf2ed]">Mensal</h3>
                <p className="mt-2 text-2xl font-bold text-[#edf2ed]">R$ 9,90<span className="text-sm font-normal text-[#89978e]"> / mês</span></p>
                <button
                  type="button"
                  disabled={loading || Boolean(processingPlan)}
                  onClick={() => startCheckout('monthly')}
                  className="mt-4 min-h-11 w-full rounded-xl bg-[#91b49d] px-4 py-2.5 text-sm font-bold text-[#101715] hover:bg-[#a7c8b7] disabled:opacity-50"
                >
                  {processingPlan === 'monthly' ? 'Conectando...' : 'Assinar mensal'}
                </button>
              </article>
              <article className="rounded-2xl border border-[#91b49d]/40 bg-[#1b2921] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-[#edf2ed]">Anual</h3>
                  <span className="rounded-full bg-[#91b49d]/10 px-2 py-1 text-[10px] font-semibold text-[#c3d7c8]">2 meses de economia</span>
                </div>
                <p className="mt-2 text-2xl font-bold text-[#edf2ed]">R$ 99,00<span className="text-sm font-normal text-[#89978e]"> / ano</span></p>
                <button
                  type="button"
                  disabled={loading || Boolean(processingPlan)}
                  onClick={() => startCheckout('annual')}
                  className="mt-4 min-h-11 w-full rounded-xl bg-[#91b49d] px-4 py-2.5 text-sm font-bold text-[#101715] hover:bg-[#a7c8b7] disabled:opacity-50"
                >
                  {processingPlan === 'annual' ? 'Conectando...' : 'Assinar anual'}
                </button>
              </article>
            </div>
          )}
          <p className="mt-4 text-xs leading-5 text-[#89978e]">
            O plano anual equivale a R$ 8,25 por mês, com cobrança única a cada 12 meses.
          </p>
        </section>

        <section className="rounded-2xl border border-[#2e3a33] bg-[#151e19] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <Building2 aria-hidden="true" className="text-[#a7c8b7]" size={20} />
            <h2 className="text-lg font-semibold text-[#edf2ed]">Empresa ou reconhecimento da Bolha</h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-[#a3b1a8]">
            Concedido pela equipe da Bolha a empresas, organizações ou pessoas escolhidas pela rede.
            A concessão exige justificativa e fica registrada para auditoria.
          </p>
          {user?.role === 'admin' && (
            <Link
              to="/admin/verifications"
              className="mt-4 inline-flex rounded-xl border border-[#91b49d]/30 px-4 py-2.5 text-sm font-medium text-[#c3d7c8] hover:bg-[#91b49d]/10"
            >
              Gerenciar selos da rede
            </Link>
          )}
        </section>
      </main>
    </BubbleHUD>
  );
}
