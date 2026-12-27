import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import SavedApplicationRoute from './components/SavedApplicationRoute.jsx';
import AppShell from './components/AppShell.jsx';
import Dashboard from './pages/Dashboard.jsx';
import CareerProfile from './pages/CareerProfile.jsx';
import NewApplication from './pages/NewApplication.jsx';
import JobAnalysis from './pages/JobAnalysis.jsx';
import ApplicationPackage from './pages/ApplicationPackage.jsx';
import MatchAnalysis from './pages/MatchAnalysis.jsx';
import './App.css';

// The existing URLs are unchanged. A data router also provides navigation
// blocking so unsaved document drafts are not silently discarded.
const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Navigate to="/dashboard" replace /> },
      { path: '/dashboard', element: <Dashboard /> },
      { path: '/career-profile', element: <CareerProfile /> },
      { path: '/new-application', element: <NewApplication /> },
      { path: '/job-analysis', element: <SavedApplicationRoute page={JobAnalysis} /> },
      { path: '/match-analysis', element: <SavedApplicationRoute page={MatchAnalysis} /> },
      { path: '/application-package', element: <SavedApplicationRoute page={ApplicationPackage} /> },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
