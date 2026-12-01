import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import LandingPage from './pages/LandingPage';
import AuthPages from './pages/AuthPages';
import RequestAccess from './pages/RequestAccess';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import AdminDashboard from './pages/AdminDashboard';
import DashboardLayout from './components/DashboardLayout';
import DashboardOverview from './pages/DashboardOverview';
import OrgProfile from './pages/OrgProfile';
import TemplateBuilder from './pages/TemplateBuilder';
import CreateTournament from './pages/CreateTournament';
import TournamentHub from './pages/TournamentHub';
import ControlPanel from './pages/ControlPanel';
import ObsOverlay from './pages/ObsOverlay';
import OverlayStandingsPage from './pages/OverlayStandingsPage';
import PublicStandings from './pages/PublicStandings';
import NotFound from './pages/NotFound';
import {
  TermsPage,
  PrivacyPage,
  RefundPolicyPage,
  ObsGuidePage,
} from './pages/LegalPages';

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
