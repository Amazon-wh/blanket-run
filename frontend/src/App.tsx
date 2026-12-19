import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LazyMotion, MotionConfig } from 'framer-motion';
import { HomePage } from './features/home/HomePage';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './services/realtimeClient';
const AppShell = lazy(() => import('./components/AppShell').then(({ AppShell }) => ({ default: AppShell })));
const AdminAnalyticsPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminAnalyticsPage })));
const AdminDeliveriesPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminDeliveriesPage })));
const AdminInventoryPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminInventoryPage })));
const AdminMapPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminMapPage })));
const AdminOverviewPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminOverviewPage })));
const AdminRequestsPage = lazy(() => import('./features/admin/AdminPages').then((pages) => ({ default: pages.AdminRequestsPage })));
const LoginPage = lazy(() => import('./features/auth/LoginPage').then((pages) => ({ default: pages.LoginPage })));
const CentreBundlesPage = lazy(() => import('./features/centre/CentrePages').then((pages) => ({ default: pages.CentreBundlesPage })));
const CentreInventoryPage = lazy(() => import('./features/centre/CentrePages').then((pages) => ({ default: pages.CentreInventoryPage })));
const CentreOverviewPage = lazy(() => import('./features/centre/CentrePages').then((pages) => ({ default: pages.CentreOverviewPage })));
const DonorDonationDetailPage = lazy(() => import('./features/donor/DonorPages').then((pages) => ({ default: pages.DonorDonationDetailPage })));
const DonorDonationsPage = lazy(() => import('./features/donor/DonorPages').then((pages) => ({ default: pages.DonorDonationsPage })));
const DonorOverviewPage = lazy(() => import('./features/donor/DonorPages').then((pages) => ({ default: pages.DonorOverviewPage })));
const ShelterOverviewPage = lazy(() => import('./features/shelter/ShelterPages').then((pages) => ({ default: pages.ShelterOverviewPage })));
const ShelterRequestDetailPage = lazy(() => import('./features/shelter/ShelterPages').then((pages) => ({ default: pages.ShelterRequestDetailPage })));
const ShelterRequestsPage = lazy(() => import('./features/shelter/ShelterPages').then((pages) => ({ default: pages.ShelterRequestsPage })));
const VolunteerOverviewPage = lazy(() => import('./features/volunteer/VolunteerPages').then((pages) => ({ default: pages.VolunteerOverviewPage })));
const VolunteerTaskDetailPage = lazy(() => import('./features/volunteer/VolunteerPages').then((pages) => ({ default: pages.VolunteerTaskDetailPage })));
const VolunteerTasksPage = lazy(() => import('./features/volunteer/VolunteerPages').then((pages) => ({ default: pages.VolunteerTasksPage })));

const loadMotion = () => import('./components/motionFeatures').then((features) => features.default);

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotion} strict>
        <AuthProvider>
          <RealtimeProvider>
          <BrowserRouter>
            <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading page…</p>}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/" element={<HomePage />} />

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
            </Suspense>
          </BrowserRouter>
          </RealtimeProvider>
        </AuthProvider>
      </LazyMotion>
    </MotionConfig>
  );
}

export default App;
