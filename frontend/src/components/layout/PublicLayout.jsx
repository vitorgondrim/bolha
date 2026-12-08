import { Link } from 'react-router-dom';
import BrandMark from '../BrandMark';

export default function PublicLayout({
  children,
  actionLabel = 'Entrar',
  actionTo = '/login',
  variant = 'default',
}) {
  return (
    <div className={`public-shell${variant === 'auth' ? ' public-shell--auth' : ''}`}>
      <header className="public-header">
        <Link to="/" className="public-brand" aria-label="Bolha — início">
          <BrandMark />
        </Link>
        <div className="public-header__actions">
          <span className="public-header__note">Rede efêmera · contador de até 48 horas</span>
          <Link to={actionTo} className="public-header__link">
            {actionLabel}
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      <main className="public-main">{children}</main>

      <footer className="public-footer">
        <span>As interações renovam o tempo da conversa até o limite de 48 horas.</span>
        <span>Feita para o agora</span>
      </footer>
    </div>
  );
}
