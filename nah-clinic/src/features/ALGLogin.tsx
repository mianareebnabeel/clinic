import { useEffect, useState } from 'react';
import { algSignIn } from '../services/ALGSupabase';
import { ALG_CLINIC } from '../services/ALGClinicInfo';
import type { ALGTheme } from '../services/ALGTheme';
import ALGIcon from '../components/ALGIcons';
import '../styles/ALGLogin.css';

/**
 * Clinic sign-in (Supabase Auth, email + password). The whole app sits behind
 * this screen: patient data is never shown without a login. The session is
 * kept in the browser, so after the first sign-in the app also opens offline.
 * The clinic user account itself is created by the clinic owner in the
 * Supabase dashboard (Authentication → Add user) — there is no sign-up here.
 * The theme toggle lives here too (v2.2.17) so the sign-in screen itself can
 * be switched between light and dark.
 */
export default function ALGLogin({ theme, onToggleTheme, notice, onAbandon }: {
  theme: ALGTheme; onToggleTheme: () => void;
  /** An informational banner above the form (v2.2.19, m21/m26): a slow sign-in check, or a post-logout confirmation. */
  notice?: string;
  /** When set, the login is shown over the still-running app because the session expired mid-use (v2.2.19, m22) — this signs out and discards the unsaved work instead. */
  onAbandon?: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // v2.2.19 (m24): reactive — the banner used to be computed once per render,
  // so going offline (or back online) on the login screen never showed it.
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) { setErr('Enter your email and password.'); return; }
    if (offline) { setErr('You are offline. Sign-in needs internet the first time; after that the app works offline.'); return; }
    setBusy(true); setErr('');
    const r = await algSignIn(email, password);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Sign-in failed. Please try again.');
    // On success the app's auth listener picks up the session and opens the app.
  }

  return (
    <div className="alg-login-wrap">
      <button className="alg-theme alg-login-theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
        <ALGIcon name={theme === 'dark' ? 'sun' : 'moon'} size={19} /></button>
      <form className="alg-login" onSubmit={submit}>
        <img src="./ALGLogo.png" alt="" className="alg-login-logo" />
        <h1>{ALG_CLINIC.name}</h1>
        <p className="alg-login-sub">Sign in to open the clinic app</p>
        {notice && <p className="alg-login-notice" role="status">{notice}</p>}
        {offline && <p className="alg-login-offline" role="status">You are offline. Sign-in needs internet once; after that the app works offline.</p>}
        <label>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="clinic@example.com" /></label>
        <label>Password
          <span className="alg-login-pw">
            <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" />
            <button type="button" className="alg-link" onClick={() => setShowPassword(s => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button>
          </span>
        </label>
        {err && <p className="alg-err" role="alert">{err}</p>}
        <button className="alg-btn alg-login-btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="alg-login-hint">Your data stays on this device and syncs to the clinic cloud when you are online.</p>
        {/* v2.2.19 (m25): no reset flow is built — the clinic account lives in Supabase, so a forgotten password is reset there. */}
        <p className="alg-login-hint">Forgot your password? The clinic owner can reset it in the Supabase dashboard (Authentication → Users).</p>
        {onAbandon && <p className="alg-login-hint"><button type="button" className="alg-link" onClick={onAbandon}>Sign out instead — this discards your unsaved changes</button></p>}
      </form>
    </div>
  );
}
