import React, { Component, Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import LandingPage from './pages/LandingPage';
import NotFound from './pages/NotFound';

const AuthPages = lazy(() => import('./pages/AuthPages'));
const RequestAccess = lazy(() => import('./pages/RequestAccess'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const DashboardLayout = lazy(() => import('./components/DashboardLayout'));
const DashboardOverview = lazy(() => import('./pages/DashboardOverview'));
const OrgProfile = lazy(() => import('./pages/OrgProfile'));
const TemplateBuilder = lazy(() => import('./pages/TemplateBuilder'));
const CreateTournament = lazy(() => import('./pages/CreateTournament'));
const TournamentHub = lazy(() => import('./pages/TournamentHub'));
const ControlPanel = lazy(() => import('./pages/ControlPanel'));
const ObsOverlay = lazy(() => import('./pages/ObsOverlay'));
const OverlayStandingsPage = lazy(() => import('./pages/OverlayStandingsPage'));
const PublicStandings = lazy(() => import('./pages/PublicStandings'));
const TermsPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.PrivacyPage })));
const RefundPolicyPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.RefundPolicyPage })));
const ObsGuidePage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.ObsGuidePage })));

const RouteFallback = () => (
  <div className="flex items-center justify-center min-h-screen" style={{ background: '#07080d' }}>
    <div className="spinner-lg" aria-label="Loading view"></div>
  </div>
);

class RouteErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || 'An unexpected error occurred while loading this view.';
    return (
      <div
        className="flex flex-col items-center justify-center min-h-screen"
        style={{
          background: '#07080d',
          color: '#f8fafc',
          padding: 24,
          textAlign: 'center',
          gap: 14,
        }}
      >
        <div
          style={{
            maxWidth: 520,
            padding: 24,
            borderRadius: 12,
            border: '1px solid rgba(250, 204, 21, 0.3)',
            background: '#0f131f',
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: '1.15rem', color: '#facc15' }}>
            View Failed to Load
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.5 }}>
            {message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '9px 18px',
              borderRadius: 8,
              border: 'none',
              background: '#facc15',
              color: '#090b12',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Reload Application
          </button>
        </div>
      </div>
    );
  }
}

const RouteSeoManager = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    const isPrivateOrUtility = /^\/(dashboard|admin|control|overlay|reset-password)/.test(pathname);
    let metaRobots = document.querySelector('meta[name="robots"]');
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.setAttribute('name', 'robots');
      document.head.appendChild(metaRobots);
    }
    metaRobots.setAttribute('content', isPrivateOrUtility ? 'noindex, nofollow' : 'index, follow');
  }, [pathname]);

  return null;
};

const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="spinner-lg" aria-label="Loading"></div>
      </div>
    );
  }

  return user ? children : <Navigate to="/login" replace />;
};

const OrganizerRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="spinner-lg" aria-label="Loading"></div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'crew_member') return <Navigate to="/dashboard" replace />;
  return children;
};

const AdminRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="spinner-lg" aria-label="Loading"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== 'super_admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="spinner-lg" aria-label="Loading"></div>
      </div>
    );
  }

  if (user) {
    return user.role === 'super_admin' ? (
      <Navigate to="/admin" replace />
    ) : (
      <Navigate to="/dashboard" replace />
    );
  }

  return children;
};

const AppRoutes = () => (
  <>
    <RouteSeoManager />
    <RouteErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
      {/* Public Routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/refund-policy" element={<RefundPolicyPage />} />
      <Route path="/obs-guide" element={<ObsGuidePage />} />
      <Route path="/login" element={<PublicRoute><AuthPages /></PublicRoute>} />
      <Route path="/request-access" element={<PublicRoute><RequestAccess /></PublicRoute>} />
      <Route path="/register" element={<Navigate to="/request-access" replace />} />
      <Route path="/forgot-password" element={<PublicRoute><ForgotPassword /></PublicRoute>} />
      <Route path="/reset-password/:token" element={<ResetPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* Super Admin Dashboard */}
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminDashboard />
          </AdminRoute>
        }
      />

      {/* Public Shareable Standings & OBS Overlay Routes */}
      <Route path="/standings/:streamKey" element={<PublicStandings />} />
      <Route path="/overlay/:streamKey" element={<ObsOverlay />} />
      <Route path="/overlay/live/:streamKey" element={<ObsOverlay />} />
      <Route path="/overlay/standings/:streamKey" element={<OverlayStandingsPage />} />

      {/* Control Panel Top-Level Alias */}
      <Route
        path="/control/:id"
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<ControlPanel />} />
      </Route>

      {/* Protected Dashboard Routes */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardOverview />} />
        <Route path="settings" element={<OrgProfile />} />
        <Route path="org" element={<Navigate to="/dashboard/settings" replace />} />
        <Route path="templates" element={<OrganizerRoute><TemplateBuilder /></OrganizerRoute>} />
        <Route path="templates/new" element={<OrganizerRoute><TemplateBuilder /></OrganizerRoute>} />
        <Route path="tournaments" element={<CreateTournament />} />
        <Route path="tournaments/new" element={<OrganizerRoute><CreateTournament /></OrganizerRoute>} />
        <Route path="tournaments/:id" element={<TournamentHub />} />
        <Route path="tournaments/:id/control" element={<ControlPanel />} />
      </Route>

      {/* Proper 404 Handling */}
      <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  </>
);

const App = () => (
  <AuthProvider>
    <SocketProvider>
      <AppRoutes />
    </SocketProvider>
  </AuthProvider>
);

export default App;
