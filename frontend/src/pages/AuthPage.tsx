import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../state';
export default function AuthPage() {
  const { user, signIn, request } = useAuth(); const location = useLocation(); const navigate = useNavigate();
  const register = location.pathname === '/register';
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  if (user) return <Navigate to="/projects" replace />;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true); const form = new FormData(event.currentTarget);
    try {
      const email = String(form.get('email')), password = String(form.get('password'));
      if (register) {
        await request('/auth/register', { method: 'POST', body: JSON.stringify({ name: form.get('name'), email, password }) });
        setNotice('Account created. Sign in below. A project manager can add you to a team.'); navigate('/login');
      } else { await signIn(email, password); const from = location.state?.from; navigate(typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/projects', { replace: true }); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <main className="auth-layout"><div className="auth-story"><p className="eyebrow">TEST CASE MANAGEMENT</p><h1>Better tests.<br />Confident releases.</h1><p>Bring your projects, people, and quality workflows together in one shared workspace.</p><div className="story-line">Plan together · Test clearly · Track progress</div></div>
    <section className="auth-card"><h2>{register ? 'Create your account' : 'Welcome back'}</h2><p>{register ? 'Join your team as a tester.' : 'Sign in to your testing workspace.'}</p>
      {notice && <p role="status" className="notice">{notice}</p>}{error && <p role="alert" className="error">{error}</p>}
      <form onSubmit={submit}>{register && <label>Full name<input name="name" required maxLength={200} autoComplete="name" /></label>}
        <label>Email address<input name="email" type="email" required autoComplete="username" maxLength={254} /></label>
        <label>Password<input name="password" type="password" required minLength={register ? 12 : undefined} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} /></label>
        {register && <small>Use at least 12 characters.</small>}<button disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
      </form><p>{register ? 'Already have an account?' : 'New to the team?'} <Link onClick={() => { setError(''); setNotice(''); }} to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link></p>
    </section></main>;
}
