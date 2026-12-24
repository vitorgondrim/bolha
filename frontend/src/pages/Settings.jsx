import { useNavigate } from 'react-router-dom';
import { LogOut, UserRound, Bell, ShieldCheck } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import useAuth from '../hooks/useAuth';
import useToast from '../hooks/useToast';
import { isFeatureAvailable } from '../config/temporaryFeatures';

export default function Settings() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      toast.error('Não foi possível confirmar o encerramento da sessão no servidor.');
    } finally {
      navigate('/', { replace: true });
    }
  };

  return (
    <BubbleHUD>
      <main className="mx-auto max-w-2xl space-y-4 pb-10">
        <header className="glass-card p-6">
          <h1 className="section-heading">⚙️ Configurações</h1>
          <p className="section-description mt-2">Sua conta e acesso à Bolha.</p>
        </header>

        <section className="glass-card p-5" aria-labelledby="account-settings-title">
          <div className="flex items-start gap-4">
            <UserRound className="mt-1 text-cyan-300" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 id="account-settings-title" className="font-bold text-white">Conta</h2>
              <p className="mt-1 text-sm text-slate-400">
                Conectado como <span className="text-cyan-200">@{user?.username}</span>
              </p>
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="mt-4 rounded-full border border-white/10 px-4 py-2 text-sm text-slate-200 hover:border-cyan-400/50"
              >
                Ver e editar perfil
              </button>
            </div>
          </div>
        </section>

        <section className="glass-card p-5" aria-labelledby="notifications-settings-title">
          <div className="flex items-start gap-4">
            <Bell className="mt-1 text-lime-300" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 id="notifications-settings-title" className="font-bold text-white">Notificações</h2>
              <p className="mt-1 text-sm text-slate-400">
                Veja comentários, sopros e avisos recebidos na sua caixa de notificações.
              </p>
              <button
                type="button"
                disabled={!isFeatureAvailable('notifications')}
                title={!isFeatureAvailable('notifications') ? 'Indisponível por enquanto' : undefined}
                onClick={() => { if (isFeatureAvailable('notifications')) navigate('/notifications'); }}
                className="mt-4 rounded-full border border-white/10 px-4 py-2 text-sm text-slate-200 hover:border-lime-400/50"
              >
                Abrir notificações
              </button>
            </div>
          </div>
        </section>

        <section className="glass-card p-5" aria-labelledby="privacy-settings-title">
          <div className="flex items-start gap-4">
            <ShieldCheck className="mt-1 text-violet-300" aria-hidden="true" />
            <div>
              <h2 id="privacy-settings-title" className="font-bold text-white">Privacidade e sessão</h2>
              <p className="mt-1 text-sm text-slate-400">
                Sua sessão usa cookies protegidos. Ao sair, ela é encerrada neste dispositivo.
              </p>
            </div>
          </div>
        </section>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 font-semibold text-rose-200 hover:bg-rose-500/20"
        >
          <LogOut size={18} aria-hidden="true" />
          Sair da conta
        </button>
      </main>
    </BubbleHUD>
  );
}
