import {ToastContainer} from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { lazy, Suspense, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ProjectProvider, useAuth, useProject, useTheme } from './state';
const CaseTransfer=lazy(()=>import('./pages/CaseTransfer'));
const Schedules=lazy(()=>import('./pages/Schedules'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const Projects = lazy(() => import('./pages/Projects'));
const ProjectDetails = lazy(() => import('./pages/ProjectDetails'));
const Users = lazy(() => import('./pages/Users'));
const Cases = lazy(() => import('./pages/Cases'));
const CaseEditor = lazy(() => import('./pages/CaseEditor'));
const CaseDetails = lazy(() => import('./pages/CaseDetails'));
const Suites = lazy(() => import('./pages/Suites'));
const SuiteDetails = lazy(() => import('./pages/SuiteDetails'));
const Runs = lazy(() => import('./pages/Runs'));
const RunDetails = lazy(() => import('./pages/RunDetails'));
const Defects = lazy(() => import('./pages/Defects'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
function Protected() {
  const { user } = useAuth(); const location = useLocation();
  return user ? <ProjectProvider key={user.id}><Shell /></ProjectProvider> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}
function Shell() {
  const { user, logout, isAdmin } = useAuth(); const { project } = useProject(); const [error, setError] = useState('');
  return <><header><NavLink className="brand" to="/projects">TestCase<span>Workspace</span></NavLink><nav aria-label="Main navigation"><NavLink to="/projects">Projects</NavLink>{isAdmin && <NavLink to="/admin/users">Users</NavLink>}</nav><div className="account"><span>{user?.name}<small>{user?.role}</small></span><button className="secondary" onClick={() => { setError(''); void logout().catch(e => setError(e.message)); }}>Sign out</button></div></header>
    <main>{project && <p className="eyebrow">{project.name}</p>}{error && <p role="alert" className="error">{error}</p>}<Outlet /></main></>;
}
function AdminOnly() { return useAuth().isAdmin ? <Users /> : <Navigate to="/projects" replace />; }
export default function App() {
  const { theme, toggleTheme } = useTheme();
  return <><ToastContainer position="top-right" autoClose={5000} theme={theme} limit={3} role="status" pauseOnFocusLoss pauseOnHover closeOnClick/><div className="theme-toolbar"><button className="secondary" aria-label="Dark mode" aria-pressed={theme === 'dark'} onClick={toggleTheme}>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button></div><Suspense fallback={<main role="status">Loading workspace…</main>}><Routes>
    <Route path="/login" element={<AuthPage />} /><Route path="/register" element={<AuthPage />} />
    <Route element={<Protected />}><Route path="/projects" element={<Projects />} /><Route path="/projects/:id" element={<ProjectDetails />} /><Route path="/projects/:id/settings" element={<ProjectDetails />} /><Route path="/admin/users" element={<AdminOnly />} /></Route>
    <Route element={<Protected />}><Route path="/projects/:id/testcases" element={<Cases/>}/><Route path="/projects/:id/testcases/new" element={<CaseEditor/>}/><Route path="/projects/:id/testcases/:caseId" element={<CaseDetails/>}/><Route path="/projects/:id/testcases/:caseId/edit" element={<CaseEditor/>}/><Route path="/projects/:id/suites" element={<Suites/>}/><Route path="/projects/:id/suites/:suiteId" element={<SuiteDetails/>}/></Route>
    <Route element={<Protected />}><Route path="/projects/:id/runs" element={<Runs/>}/><Route path="/projects/:id/runs/:runId" element={<RunDetails/>}/><Route path="/projects/:id/defects" element={<Defects/>}/></Route>
    <Route element={<Protected />}><Route path="/projects/:id/dashboard" element={<Dashboard/>}/><Route path="/projects/:id/suites/:suiteId/report" element={<Dashboard/>}/></Route>
    <Route element={<Protected/>}><Route path="/projects/:id/transfer" element={<CaseTransfer/>}/><Route path="/projects/:id/schedules" element={<Schedules/>}/></Route>
    <Route path="*" element={<Navigate to="/projects" replace />} />
  </Routes></Suspense></>;
}
