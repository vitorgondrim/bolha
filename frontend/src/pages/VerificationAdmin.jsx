import { useState } from 'react';
import { Link } from 'react-router-dom';
import BubbleHUD from '../components/BubbleHUD';
import VerifiedBadge from '../components/VerifiedBadge';
import useAuth from '../hooks/useAuth';
import api from '../services/api';

export default function VerificationAdmin() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const searchUsers = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const response = await api.get('/moderation/verifications', {
        params: { search: search.trim() },
      });
      setUsers(response.data.users || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível buscar os usuários.');
    } finally {
      setLoading(false);
    }
  };

  const updateVerification = async (targetUser, action) => {
    setSavingId(targetUser._id);
    setError('');
    setNotice('');
    try {
      const response = await api.patch(`/moderation/verifications/${targetUser._id}`, {
        action,
        reason: reason.trim(),
      });
      setUsers((currentUsers) => currentUsers.map((entry) => (
        entry._id === targetUser._id ? response.data.user : entry
      )));
      setNotice(response.data.unchanged ? 'O selo já estava nesse estado.' : 'Selo atualizado e ação registrada.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Não foi possível atualizar o selo.');
    } finally {
      setSavingId('');
    }
  };

  if (user?.role !== 'admin') {
    return (
      <BubbleHUD>
        <section className="glass-card p-8 text-center">
          <h1 className="text-xl font-bold text-white">Área restrita</h1>
          <p className="mt-2 text-sm text-slate-400">Somente administradores podem gerenciar este selo.</p>
        </section>
      </BubbleHUD>
    );
  }

  return (
    <BubbleHUD>
      <main className="mx-auto max-w-3xl space-y-5 pb-12">
        <header className="glass-card p-6">
          <Link to="/verification" className="text-xs text-sky-300 hover:text-sky-200">← Verificação</Link>
          <h1 className="section-heading mt-3">Reconhecimento da Bolha</h1>
          <p className="section-description mt-2">
            Conceda ou remova o selo de empresa/reconhecimento e registre a justificativa.
          </p>
        </header>

        <form onSubmit={searchUsers} className="glass-card space-y-4 p-6">
          <label className="block text-sm text-slate-300">
            Buscar por nome de usuário
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              minLength={3}
              maxLength={20}
              required
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-sky-400"
              placeholder="ex.: vitorgondrim"
            />
          </label>
          <label className="block text-sm text-slate-300">
            Justificativa (obrigatória para conceder)
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              rows={3}
              className="mt-2 w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-sky-400"
              placeholder="Ex.: organização parceira reconhecida pela rede."
            />
          </label>
          <button
            type="submit"
            disabled={loading || search.trim().length < 3}
            className="rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {loading ? 'Buscando...' : 'Buscar'}
          </button>
        </form>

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

        <div className="space-y-3">
          {users.map((targetUser) => {
            const hasNetworkBadge = targetUser.verificationTypes?.includes('network');
            return (
              <article key={targetUser._id} className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-slate-800 text-white">
                    {targetUser.avatarUrl
                      ? <img src={targetUser.avatarUrl} alt="" className="h-full w-full object-cover" />
                      : targetUser.username?.charAt(0)?.toUpperCase()}
                  </div>
                  <div>
                    <p className="font-semibold text-white">@{targetUser.username}</p>
                    <VerifiedBadge verificationTypes={targetUser.verificationTypes} />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingId === targetUser._id || (hasNetworkBadge ? false : !reason.trim())}
                  onClick={() => updateVerification(targetUser, hasNetworkBadge ? 'revoke' : 'grant')}
                  className={`rounded-xl border px-4 py-2 text-sm font-medium disabled:opacity-50 ${
                    hasNetworkBadge
                      ? 'border-rose-400/30 text-rose-200 hover:bg-rose-400/10'
                      : 'border-sky-400/30 text-sky-200 hover:bg-sky-400/10'
                  }`}
                >
                  {savingId === targetUser._id ? 'Salvando...' : hasNetworkBadge ? 'Remover selo' : 'Conceder selo'}
                </button>
              </article>
            );
          })}
        </div>
      </main>
    </BubbleHUD>
  );
}
