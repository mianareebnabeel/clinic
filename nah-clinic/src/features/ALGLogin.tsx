import { useEffect, useState } from 'react';
import { algSignIn } from '../services/ALGSupabase';
import { ALG_CLINIC } from '../services/ALGClinicInfo';
import type { ALGTheme } from '../services/ALGTheme';
import ALGIcon from '../components/ALGIcons';
import '../styles/ALGLogin.css';

/**
 * Clinic sign-in (Supabase Auth, email + password), styled after the
 * approved reference entrance: blue splash with centred clinic logo,
 * layered wave header, Welcome Back and a white sheet. This is the real
 * clinic app, so there are no prefilled/demo credentials and no social or
 * sign-up controls. The clinic account is created by the owner in
 * Supabase; patient data is never shown without a login.
 */
export default function ALGLogin({ theme, onToggleTheme, notice, onAbandon }: {
  theme: ALGTheme; onToggleTheme: () => void;
  notice?: string;
  onAbandon?: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErr('Enter your email and password.');
      return;
    }
    if (offline) {
      setErr('You are offline. Sign-in needs internet the first time; after that the app works offline.');
      return;
    }
    setBusy(true); setErr('');
    const r = await algSignIn(email, password);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Sign-in failed. Please try again.');
    // On success the app auth listener picks up the session and opens the app.
  }


  return (
    <div className="alg-login-wrap">
      <div className="alg-login-splash" aria-hidden="true">
        <span className="alg-login-splash-chip"><img src="./ALGLogo.png" alt="" /></span>
      </div>
      <button className="alg-theme alg-login-theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
        <ALGIcon name={theme === 'dark' ? 'sun' : 'moon'} size={19} /></button>
      <header className="alg-login-hero">
        <svg className="alg-login-waves" viewBox="0 0 1440 560" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="algWavePink" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#7b2ff7" /><stop offset=".55" stopColor="#c86dd7" /><stop offset="1" stopColor="#f15bb5" />
            </linearGradient>
            <linearGradient id="algWaveViolet" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#2b3bff" /><stop offset="1" stopColor="#9b5de5" />
            </linearGradient>
            <linearGradient id="algWaveBlue" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#1b2cc1" /><stop offset="1" stopColor="#4f7cff" />
            </linearGradient>
          </defs>
          <path d="M0 300 C300 210 620 330 940 235 C1150 175 1310 150 1440 95 L1440 0 L0 0 Z" fill="#0a0a63" />
          <path d="M0 345 C320 250 640 375 960 275 C1170 210 1320 180 1440 125 L1440 40 C1280 105 1100 150 900 205 C600 285 300 235 0 300 Z" fill="url(#algWaveBlue)" opacity=".85" />
          <path d="M0 395 C330 300 650 425 970 325 C1180 260 1330 225 1440 175 L1440 105 C1290 165 1110 205 910 260 C610 340 310 290 0 350 Z" fill="url(#algWaveViolet)" opacity=".9" />
          <path d="M0 450 C340 355 660 480 980 380 C1190 315 1340 275 1440 230 L1440 165 C1300 220 1120 260 920 315 C620 395 320 345 0 405 Z" fill="url(#algWavePink)" />
          <path d="M0 560 L0 470 C360 390 700 505 1020 415 C1210 362 1350 325 1440 290 L1440 560 Z" fill="#080852" />
        </svg>
        <div className="alg-login-hero-in">
          <div className="alg-login-brandrow">
            <span className="alg-login-mark"><img src="./ALGLogoIcon.png" alt="" /></span>
            <span className="alg-login-wordmark">{ALG_CLINIC.name}</span>
          </div>
          <h1>Welcome Back</h1>
          <p>{ALG_CLINIC.doctor}</p>
        </div>
      </header>
      <main className="alg-login-sheet">
        <form className="alg-login" onSubmit={submit}>
          {notice && <p className="alg-login-notice" role="status">{notice}</p>}
          {offline && <p className="alg-login-offline" role="status">You are offline. Sign-in needs internet once; after that the app works offline.</p>}
          <label className="alg-login-label">Email
            <span className="alg-login-field">
              <ALGIcon name="mail" size={21} />
              <input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" aria-label="Email" />
            </span>
          </label>
          <label className="alg-login-label">Password
            <span className="alg-login-field alg-login-pw">
              <ALGIcon name="lock" size={21} />
              <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" aria-label="Password" />
              <button type="button" className="alg-login-eye" onClick={() => setShowPassword(s => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                <ALGIcon name={showPassword ? 'eyeOff' : 'eye'} size={21} /></button>
            </span>
          </label>
          {err && <p className="alg-err" role="alert">{err}</p>}
          <button className="alg-login-btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Log in'}</button>
          {onAbandon && <p className="alg-login-hint"><button type="button" className="alg-link" onClick={onAbandon}>Sign out instead — this discards your unsaved changes</button></p>}
        </form>
        <p className="alg-login-foot">Your data stays on this device and syncs to the clinic cloud when you are online.<br />Forgot your password? The clinic owner can reset it in the Supabase dashboard (Authentication → Users).</p>
      </main>
    </div>
  );
}
