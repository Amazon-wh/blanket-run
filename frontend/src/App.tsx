import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { AuthProvider, ROLE_HOME_PATH, useAuth } from './context/AuthContext';
import {
  AdminAnalyticsPage,
  AdminDeliveriesPage,
  AdminInventoryPage,
  AdminMapPage,
  AdminOverviewPage,
  AdminRequestsPage,
} from './features/admin/AdminPages';
import { LoginPage } from './features/auth/LoginPage';
import {
  CentreBundlesPage,
  CentreInventoryPage,
  CentreOverviewPage,
} from './features/centre/CentrePages';
import {
  DonorDonationDetailPage,
  DonorDonationsPage,
  DonorOverviewPage,
} from './features/donor/DonorPages';
import {
  ShelterOverviewPage,
  ShelterRequestDetailPage,
  ShelterRequestsPage,
} from './features/shelter/ShelterPages';
import {
  VolunteerOverviewPage,
  VolunteerTaskDetailPage,
  VolunteerTasksPage,
} from './features/volunteer/VolunteerPages';

function RootRedirect() {
  const { user } = useAuth();
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={ROLE_HOME_PATH[user.role]} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<RootRedirect />} />

          <Route element={<AppShell />}>
            <Route path="/donor" element={<DonorOverviewPage />} />
            <Route path="/donor/donations" element={<DonorDonationsPage />} />
            <Route
              path="/donor/donations/:id"
              element={<DonorDonationDetailPage />}
            />

            <Route path="/centre" element={<CentreOverviewPage />} />
            <Route path="/centre/inventory" element={<CentreInventoryPage />} />
            <Route path="/centre/bundles" element={<CentreBundlesPage />} />

            <Route path="/shelter" element={<ShelterOverviewPage />} />
            <Route
              path="/shelter/requests"
              element={<ShelterRequestsPage />}
            />
            <Route
              path="/shelter/requests/:id"
              element={<ShelterRequestDetailPage />}
            />

            <Route path="/volunteer" element={<VolunteerOverviewPage />} />
            <Route path="/volunteer/tasks" element={<VolunteerTasksPage />} />
            <Route
              path="/volunteer/tasks/:id"
              element={<VolunteerTaskDetailPage />}
            />

            <Route path="/admin" element={<AdminOverviewPage />} />
            <Route path="/admin/map" element={<AdminMapPage />} />
            <Route path="/admin/requests" element={<AdminRequestsPage />} />
            <Route path="/admin/inventory" element={<AdminInventoryPage />} />
            <Route
              path="/admin/deliveries"
              element={<AdminDeliveriesPage />}
            />
            <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
