import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock3, ShoppingBag } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import Verification from './Verification';
import api from '../services/api';

const PURCHASE_STATUS = {
  pending: 'Aguardando pagamento',
  approved: 'Pago e creditado',
  failed: 'Checkout não concluído',
};

const PAYMENT_STATUS = {
  rejected: 'Última tentativa recusada; tente novamente pelo checkout.',
  cancelled: 'Última tentativa cancelada.',
  in_process: 'Pagamento em análise.',
  pending: 'Pagamento pendente.',
};

const formatPrice = (amountCents) => new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
}).format(amountCents / 100);

export default function Wallet() {
  const location = useLocation();
  const navigate = useNavigate();
  const [wallet, setWallet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processingPack, setProcessingPack] = useState('');
  const [activeShopTab, setActiveShopTab] = useState(() => (
    new URLSearchParams(location.search).get('section') === 'verification' ? 'verificacao' : 'sopros'
  ));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchWallet = useCallback(async () => {
    try {
      const response = await api.get('/wallet/status');
      setWallet(response.data);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível carregar sua carteira.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWallet();
    const checkoutResult = new URLSearchParams(location.search).get('checkout');
    if (checkoutResult) {
      setNotice('Retorno do Mercado Pago recebido. O saldo só muda após confirmação do pagamento.');
    }
  }, [fetchWallet, location.search]);

  useEffect(() => {
    if (!wallet?.purchases?.some((purchase) => purchase.status === 'pending')) return undefined;
    const intervalId = window.setInterval(fetchWallet, 15000);
    return () => window.clearInterval(intervalId);
  }, [fetchWallet, wallet?.purchases]);

  const startCheckout = async (pack) => {
    setProcessingPack(pack.id);
    setError('');
    setNotice('');
    try {
      const response = await api.post('/wallet/checkout', { pack: pack.id });
      if (response.data.completed) {
        setNotice('Este pagamento já foi confirmado. Atualizando sua carteira.');
        await fetchWallet();
        return;
      }
      window.location.assign(response.data.checkoutUrl);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível iniciar o pagamento.');
    } finally {
      setProcessingPack('');
    }
  };

  const hasPendingPurchase = wallet?.purchases?.some((purchase) => purchase.status === 'pending');
  const pendingPurchase = wallet?.purchases?.find((purchase) => purchase.status === 'pending');
  const selectShopTab = (tab) => {
    setActiveShopTab(tab);
    const params = new URLSearchParams(location.search);
    if (tab === 'verificacao') params.set('section', 'verification');
    else params.delete('section');
    const search = params.toString();
    navigate(`${location.pathname}${search ? `?${search}` : ''}`, { replace: true });
  };

  return (
    <BubbleHUD>
      <main className="mx-auto w-full max-w-5xl space-y-6 pb-12">
        <header className="flex items-center gap-3 px-1 pt-1">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#91b49d]/20 bg-[#91b49d]/10 text-[#a7c8b7]">
            <ShoppingBag aria-hidden="true" size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#edf2ed]">Loja</h1>
            <p className="mt-0.5 text-sm text-[#89978e]">Escolha o que você quer adquirir.</p>
          </div>
        </header>

        {(error || notice) && (
          <div
            role={error ? 'alert' : 'status'}
            className={`rounded-2xl border p-4 text-sm ${
              error
                ? 'border-rose-500/30 bg-rose-950/40 text-rose-200'
                : 'border-sky-400/20 bg-sky-400/5 text-sky-100'
            }`}
          >
            {error || notice}
          </div>
        )}

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#314138] bg-[#151e19] px-4 py-3 sm:px-5" aria-label="Saldo de sopros">
          <div className="flex items-baseline gap-2">
            <span className="text-sm text-[#a3b1a8]">Saldo</span>
            <strong className="text-2xl font-bold text-[#edf2ed]">{wallet?.totalAvailable ?? '—'}</strong>
            <span className="text-xs text-[#89978e]">disponíveis</span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#89978e]">
            <span><strong className="text-[#c3cec5]">{wallet?.balance ?? '—'}</strong> comprados · não expiram</span>
            <span><strong className="text-[#c3cec5]">{wallet ? `${wallet.dailyRemaining}/${wallet.dailyLimit}` : '—'}</strong> gratuitos hoje</span>
          </div>
        </section>

        <div role="tablist" aria-label="Tipo de compra" className="grid grid-cols-2 rounded-xl border border-[#2e3a33] bg-[#121a16] p-1">
          <button type="button" role="tab" aria-selected={activeShopTab === 'sopros'} onClick={() => selectShopTab('sopros')} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition ${activeShopTab === 'sopros' ? 'bg-[#91b49d] text-[#101715]' : 'text-[#a3b1a8] hover:bg-white/5'}`}>
            Comprar sopros
          </button>
          <button type="button" role="tab" aria-selected={activeShopTab === 'verificacao'} onClick={() => selectShopTab('verificacao')} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition ${activeShopTab === 'verificacao' ? 'bg-[#91b49d] text-[#101715]' : 'text-[#a3b1a8] hover:bg-white/5'}`}>
            Assinatura verificada
          </button>
        </div>

        {activeShopTab === 'sopros' && <section id="comprar-sopros" role="tabpanel" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#edf2ed]">Pacotes de sopros</h2>
              <p className="mt-1 text-sm text-[#89978e]">Os gratuitos são usados primeiro. Os comprados não expiram.</p>
            </div>
            <span className="text-[11px] text-[#75847b]">Checkout seguro · Mercado Pago</span>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-[#2e3a33] bg-[#151e19] p-5 text-sm text-[#89978e]">Carregando pacotes...</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-3">
              {(wallet?.packs || []).map((pack) => (
                <article
                  key={pack.id}
                  className={`relative flex flex-col rounded-2xl border p-5 ${
                    pack.id === 'value'
                      ? 'border-[#91b49d]/45 bg-[#1b2921]'
                      : 'border-[#2e3a33] bg-[#151e19]'
                  }`}
                >
                  {pack.id === 'value' && <span className="absolute right-4 top-4 rounded-full bg-[#91b49d]/15 px-2.5 py-1 text-[10px] font-bold text-[#b9d2c0]">Melhor valor</span>}
                  <p className="text-sm font-semibold text-[#c3cec5]">{pack.label}</p>
                  <p className="mt-5 flex items-baseline gap-2 text-[#edf2ed]">
                    <span className="text-4xl font-bold tracking-tight">{pack.sopros}</span>
                    <span className="text-sm text-[#89978e]">sopros</span>
                  </p>
                  <p className="mt-3 text-2xl font-bold text-[#d2e1d5]">{formatPrice(pack.amountCents)}</p>
                  <button
                    type="button"
                    disabled={Boolean(processingPack) || (hasPendingPurchase && pendingPurchase?.pack !== pack.id)}
                    onClick={() => startCheckout(pack)}
                    className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#91b49d] px-4 py-2.5 text-sm font-bold text-[#101715] transition hover:bg-[#a7c8b7] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {processingPack === pack.id
                      ? 'Conectando...'
                      : pendingPurchase?.pack === pack.id
                        ? 'Retomar pagamento'
                        : 'Comprar sopros'}
                    {!processingPack && <ArrowRight size={16} aria-hidden="true" />}
                  </button>
                </article>
              ))}
            </div>
          )}
          <p className="rounded-xl border border-[#2e3a33] bg-[#151e19]/70 px-4 py-3 text-xs leading-5 text-[#89978e]">
            Comprar sopros não ativa assinatura nem selo de verificação. O saldo comprado fica na sua carteira sem prazo de validade.
          </p>
        </section>}

        {activeShopTab === 'verificacao' && <Verification embedded />}

        <details className="group rounded-2xl border border-[#2e3a33] bg-[#151e19]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-sm font-semibold text-[#c3cec5] sm:px-5">
            Histórico de compras
            <span className="text-xs font-normal text-[#75847b]">{wallet?.purchases?.length || 0} compras</span>
          </summary>
          <div className="border-t border-[#2e3a33] px-4 pb-3 sm:px-5">
          {wallet?.purchases?.length ? (
            <ul className="mt-3 divide-y divide-[#2e3a33]">
              {wallet.purchases.map((purchase) => (
                <li key={purchase._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-[#e7eee8]">
                      {purchase.sopros} sopros · {formatPrice(purchase.amountCents)}
                    </p>
                    <time className="text-xs text-[#75847b]" dateTime={purchase.createdAt}>
                      {new Date(purchase.createdAt).toLocaleString('pt-BR')}
                    </time>
                    {PAYMENT_STATUS[purchase.lastPaymentStatus] && (
                      <p className="mt-1 text-xs text-amber-200">
                        {PAYMENT_STATUS[purchase.lastPaymentStatus]}
                      </p>
                    )}
                  </div>
                  <span className={`inline-flex items-center gap-1.5 text-xs ${
                    purchase.status === 'approved' ? 'text-emerald-300' : 'text-[#a3b1a8]'
                  }`}>
                    {purchase.status === 'approved'
                      ? <CheckCircle2 size={15} aria-hidden="true" />
                      : <Clock3 size={15} aria-hidden="true" />}
                    {PURCHASE_STATUS[purchase.status] || purchase.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-[#89978e]">Suas compras aparecerão aqui após a primeira recarga.</p>
          )}
          </div>
        </details>
      </main>
    </BubbleHUD>
  );
}
