// ============================================================
// COMPONENTE: APP (ROTEADOR PRINCIPAL)
// Arquivo: src/App.jsx
//
// Define todas as rotas da aplicação com React.lazy para code splitting.
// Cada página é carregada sob demanda, reduzindo o bundle inicial.
// ============================================================

import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet, Link, useLocation, useSearchParams } from 'react-router-dom';
import useAuth from './hooks/useAuth';
import BrandMark from './components/BrandMark';
import BubbleHUD from './components/BubbleHUD';
import { featureForPath, isFeatureAvailable } from './config/temporaryFeatures';
import { IS_LEAN_MODE } from './config/experienceMode';
import { accessLocation, safeDestination, readGoogleDestination } from './utils/accessDestination';

// Páginas públicas — lazy loaded
const Home = lazy(() => import('./pages/Home'));
const LegalPage = lazy(() => import('./pages/LegalPage'));
const Register = lazy(() => import('./pages/Register'));
const GoogleAuthCallback = lazy(() => import('./pages/GoogleAuthCallback'));

// Páginas privadas — lazy loaded
const Feed = lazy(() => import('./pages/Feed'));
const Profile = lazy(() => import('./pages/Profile'));
const ProfileNotes = lazy(() => import('./pages/ProfileNotes'));
const NoteModeration = lazy(() => import('./pages/NoteModeration'));
const BubbleDetail = lazy(() => import('./pages/BubbleDetail'));
const CreateBubblePage = lazy(() => import('./pages/CreateBubblePage'));
const Explore = lazy(() => import('./pages/ExploreConstellation'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Settings = lazy(() => import('./pages/Settings'));
const Moderation = lazy(() => import('./pages/Moderation'));
const VerificationAdmin = lazy(() => import('./pages/VerificationAdmin'));
const Verification = lazy(() => import('./pages/Verification'));
const Wallet = lazy(() => import('./pages/Wallet'));

function HomeEntry() {
  const { signed, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (signed && (location.state?.authTransition || sessionStorage.getItem('bolha-auth-pending') === '1')) return <Home />;
  return signed ? <Navigate to={safeDestination(new URLSearchParams(location.search).get('returnTo')) || '/feed'} replace /> : <Home />;
}

function RootEntry() {
  const location = useLocation();
  const mode = new URLSearchParams(location.search).get('mode');
  return mode === 'login' || mode === 'register' ? <HomeEntry /> : <Feed />;
}

function CompactLegacyRedirect() {
  const { signed, loading } = useAuth();
  if (loading) return <PageLoader />;
  return <Navigate to={signed ? '/feed' : '/'} replace />;
}
function CompactCreateRedirect() {
  const { signed, loading } = useAuth();
  if (loading) return <PageLoader />;
  return <Navigate to={signed ? '/feed?panel=create' : '/'} replace />;
}

function LeanOverlay({ children }) {
  return <div className="lean-action-overlay" role="presentation">{children}</div>;
}

// ============================================================
// COMPONENTE: LOADING FALLBACK
// Mostrado enquanto o chunk da página está sendo carregado
// ============================================================
function PageLoader() {
  return (
    <div className="app-loader">
      <div className="app-loader__card glass-card">
        <BrandMark />
        <div className="app-loader__orbit" aria-hidden="true">
          <span />
        </div>
        <p>Carregando a Bolha...</p>
      </div>
    </div>
  );
}

// ============================================================
// COMPONENTE: PRIVATE ROUTE
// Wrapper que protege rotas que exigem autenticação.
// ============================================================
function PrivateRoute() {
  const { signed, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <PageLoader />;
  }

  return signed ? <Outlet /> : <Navigate to={accessLocation(location)} replace />;
}

function TemporaryFeatureRoute() {
  const { pathname } = useLocation();
  if (isFeatureAvailable(featureForPath(pathname))) return <Outlet />;
  return (
    <BubbleHUD mapNavigation>
      <section className="mx-auto flex min-h-[55dvh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center text-[#d5ebdf]">
        <h1 className="text-xl font-semibold">Indisponível por enquanto</h1>
        <p className="text-sm text-[#a8bfb2]">Esta opção está pausada temporariamente.</p>
        <Link to="/feed" className="rounded-full border border-[#8bcdb388] px-5 py-3 focus-visible:outline focus-visible:outline-2">Voltar ao mapa</Link>
      </section>
    </BubbleHUD>
  );
}
function AdminRoute() {
  const { user } = useAuth();
  return user?.role === 'admin' ? <Outlet /> : <Navigate to="/feed" replace />;
}

function FallbackRoute() {
  const { signed, loading } = useAuth();

  if (loading) {
    return <PageLoader />;
  }

  return signed ? <Navigate to="/feed" replace /> : <Navigate to="/" replace />;
}

function LegacyLoginRedirect() {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams({ mode: searchParams.get('register') === '1' ? 'register' : 'login' });
  const error = searchParams.get('error');
  if (error) params.set('error', error);
  const returnTo = safeDestination(searchParams.get('returnTo')) || (error ? readGoogleDestination() : null);
  if (returnTo) params.set('returnTo', returnTo);
  const destination = '/access?' + params.toString();

  return <Navigate to={destination} replace />;
}

function LegacyRegisterRedirect() {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams({ mode: 'register' });
  const returnTo = safeDestination(searchParams.get('returnTo'));
  if (returnTo) params.set('returnTo', returnTo);
  return <Navigate to={'/?' + params.toString()} replace />;
}

function LegacyTrendingRedirect() {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams(searchParams);
  params.delete('tab');
  params.set('focus', 'trending');
  return <Navigate to={`/explore?${params.toString()}`} replace />;
}

// ============================================================
// COMPONENTE PRINCIPAL: ROTAS
// ============================================================
export default function App() {
  const location = useLocation();
  const backgroundLocation = IS_LEAN_MODE ? location.state?.backgroundLocation : null;
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes location={backgroundLocation || location}>
        {/* ROTAS PÚBLICAS */}
        <Route path="/" element={<RootEntry />} />
        <Route path="/termos" element={<LegalPage kind="terms" />} />
        <Route path="/privacidade" element={<LegalPage kind="privacy" />} />
        <Route path="/access" element={<HomeEntry />} />
        <Route path="/login" element={<LegacyLoginRedirect />} />
        <Route path="/register" element={IS_LEAN_MODE ? <LegacyRegisterRedirect /> : <Register />} />
        <Route path="/auth/google/success" element={<GoogleAuthCallback />} />

        {/* Mapa e entrada de Explorar disponíveis para visitantes */}
        <Route path="/feed" element={<Feed />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/messages" element={<Navigate to="/feed" replace />} />
        <Route path="/profile/:username" element={<Profile />} />
        <Route path="/recados/:username" element={<ProfileNotes />} />
        <Route element={<TemporaryFeatureRoute />}>
          <Route element={<PrivateRoute />}>
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/wallet" element={<Wallet />} />
            <Route path="/verification" element={IS_LEAN_MODE ? <CompactLegacyRedirect /> : <Verification />} />
          </Route>
        </Route>
        {/* ROTAS PRIVADAS */}
        <Route element={<PrivateRoute />}>
          <Route path="/profile" element={<Profile />} />
          <Route path="/recados-moderacao" element={<NoteModeration />} />
          <Route path="/bubble/:id" element={<BubbleDetail />} />
          <Route path="/create" element={IS_LEAN_MODE ? <CompactCreateRedirect /> : <CreateBubblePage />} />
          <Route path="/leaked" element={IS_LEAN_MODE ? <CompactLegacyRedirect /> : <LegacyTrendingRedirect />} />
          <Route path="/trending" element={IS_LEAN_MODE ? <CompactLegacyRedirect /> : <LegacyTrendingRedirect />} />
          <Route path="/settings" element={IS_LEAN_MODE ? <CompactLegacyRedirect /> : <Settings />} />
          <Route element={<AdminRoute />}>
            <Route path="/moderation" element={<Moderation />} />
            <Route path="/admin/verifications" element={IS_LEAN_MODE ? <CompactLegacyRedirect /> : <VerificationAdmin />} />
          </Route>
        </Route>
        <Route path="*" element={<FallbackRoute />} />
      </Routes>
      {backgroundLocation && (
        <Routes>
          <Route element={<PrivateRoute />}>
            <Route path="/bubble/:id" element={<LeanOverlay><BubbleDetail embedded /></LeanOverlay>} />
            <Route path="/create" element={<LeanOverlay><CreateBubblePage embedded onClose={() => window.history.back()} /></LeanOverlay>} />
          </Route>
        </Routes>
      )}
    </Suspense>
  );
}
