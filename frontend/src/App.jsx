// ============================================================
// COMPONENTE: APP (ROTEADOR PRINCIPAL)
// Arquivo: src/App.jsx
//
// Define todas as rotas da aplicação com React.lazy para code splitting.
// Cada página é carregada sob demanda, reduzindo o bundle inicial.
// ============================================================

import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet, useSearchParams } from 'react-router-dom';
import useAuth from './hooks/useAuth';
import BrandMark from './components/BrandMark';

// Páginas públicas — lazy loaded
const Home = lazy(() => import('./pages/Home'));
const Register = lazy(() => import('./pages/Register'));
const GoogleAuthCallback = lazy(() => import('./pages/GoogleAuthCallback'));

// Páginas privadas — lazy loaded
const Feed = lazy(() => import('./pages/Feed'));
const Profile = lazy(() => import('./pages/Profile'));
const BubbleDetail = lazy(() => import('./pages/BubbleDetail'));
const CreateBubblePage = lazy(() => import('./pages/CreateBubblePage'));
const Explore = lazy(() => import('./pages/Explore'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Settings = lazy(() => import('./pages/Settings'));
const Moderation = lazy(() => import('./pages/Moderation'));
const VerificationAdmin = lazy(() => import('./pages/VerificationAdmin'));
const Verification = lazy(() => import('./pages/Verification'));
const Wallet = lazy(() => import('./pages/Wallet'));
const DirectMessages = lazy(() => import('./pages/DirectMessages'));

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

  if (loading) {
    return <PageLoader />;
  }

  return signed ? <Outlet /> : <Navigate to="/" replace />;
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
  const destination = searchParams.get('register') === '1' ? '/register' : '/';

  return <Navigate to={destination} replace />;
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
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* ROTAS PÚBLICAS */}
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<LegacyLoginRedirect />} />
        <Route path="/register" element={<Register />} />
        <Route path="/auth/google/success" element={<GoogleAuthCallback />} />

        {/* ROTAS PRIVADAS */}
        <Route element={<PrivateRoute />}>
          <Route path="/feed" element={<Feed />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/:username" element={<Profile />} />
          <Route path="/bubble/:id" element={<BubbleDetail />} />
          <Route path="/create" element={<CreateBubblePage />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/leaked" element={<LegacyTrendingRedirect />} />
          <Route path="/trending" element={<LegacyTrendingRedirect />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/messages" element={<DirectMessages />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/verification" element={<Verification />} />
          <Route element={<AdminRoute />}>
            <Route path="/moderation" element={<Moderation />} />
            <Route path="/admin/verifications" element={<VerificationAdmin />} />
          </Route>
          <Route path="/wallet" element={<Wallet />} />
        </Route>
        <Route path="*" element={<FallbackRoute />} />
      </Routes>
    </Suspense>
  );
}
