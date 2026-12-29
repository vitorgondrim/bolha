import { useEffect, useState } from 'react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import '../styles/profile-notes.css';

export default function NoteModeration() {
  const [reports, setReports] = useState([]);
  const [id, setId] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState(null);
  const [message, setMessage] = useState('');
  const reload = () => api.get('/recados/moderation/reports', { skipAuthRedirect: true })
    .then(({ data }) => setReports(data.reports)).catch(() => setMessage('Acesso indisponível.'));
  useEffect(() => { reload(); }, []);
  async function act(action) {
    setMessage(''); setEvidence(null);
    try {
      const { data } = await api.post('/recados/moderation/reports/' + id + '/' + action, { reason });
      if (action === 'open') setEvidence(data);
      else { setId(''); setReason(''); setMessage('Denúncia resolvida.'); await reload(); }
    } catch { setMessage('Não foi possível concluir a ação.'); }
  }
  return <BubbleHUD mapNavigation><main className="notes-page">
    <h1>Moderação de recados</h1>
    <p>O acesso exige permissão específica e motivo registrado.</p>
    {message && <p role="status">{message}</p>}
    <ul>{reports.map(report => <li key={report._id}><button onClick={() => { setId(report._id); setEvidence(null); setReason(''); }}>
      Denúncia de {new Date(report.createdAt).toLocaleDateString('pt-BR')}</button></li>)}</ul>
    {id && <form className="notes-compose" onSubmit={e => { e.preventDefault(); act('open'); }}>
      <label htmlFor="moderation-reason">Motivo do acesso ou decisão</label>
      <input id="moderation-reason" required minLength={5} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
      <button type="submit">Abrir evidência</button>
      {evidence && <><p>{evidence.evidence}</p><p>Denúncia: {evidence.reason}</p>
        <button type="button" onClick={() => act('resolve')}>Resolver</button>
        <button type="button" onClick={() => act('hide')}>Ocultar recado</button></>}
    </form>}
  </main></BubbleHUD>;
}
