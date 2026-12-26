import { useEffect, useState } from 'react';
import { getToken, request, setToken } from './api.js';
import AuthScreen from './components/AuthScreen.jsx';
import Dashboard from './components/Dashboard.jsx';

export default function App() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);

  // On page load, ask /api/me who the saved token belongs to.
  useEffect(() => {
    let cancelled = false;
    async function restore() {
      if (!getToken()) {
        setChecking(false);
        return;
      }
      try {
        const me = await request('/api/me');
        if (!cancelled) setSession({ ...me, token: getToken() });
      } catch {
        setToken('');
      } finally {
        if (!cancelled) setChecking(false);
      }
    }
    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleAuth(data) {
    setToken(data.token);
    setSession(data);
  }

  function handleLogout() {
    setToken('');
    setSession(null);
  }

  if (checking) return <div className="app-loading">Loading CampusDrive...</div>;
  if (!session) return <AuthScreen onAuth={handleAuth} />;
  return <Dashboard session={session} onLogout={handleLogout} />;
}
