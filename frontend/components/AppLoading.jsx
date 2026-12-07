'use client';
import { useEffect, useState } from 'react';

const STEPS = ['Server se connect ho raha hai…', 'Aapka account check ho raha hai…', 'Dashboard taiyar ho raha hai…'];

// App khulte waqt ka loading screen: brand logo + spinner + progress bar, badalte messages,
// aur internet slow ho to samjhane wala message (aur 20 sec baad "Dobara try karein" button).
export function AppLoading({ text }) {
  const [sec, setSec] = useState(0);
  useEffect(() => { const t = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(t); }, []);
  const msg = text || STEPS[Math.min(STEPS.length - 1, Math.floor(sec / 3))];
  return (
    <div className="appLoadingScreen" role="status" aria-live="polite">
      <div className="appLoadingCard">
        <div className="appLoadingLogo"><div className="appLoadingRing" /><div className="appLoadingMark">G</div></div>
        <b>G.R.D. MOTORS</b>
        <small>RTO Management System</small>
        <div className="appLoadingBar"><i /></div>
        <span>{msg}</span>
        {sec >= 8 && <span className="appLoadingSlow">Internet thoda slow lag raha hai, kripya wait karein.</span>}
        {sec >= 20 && <button type="button" className="appLoadingRetry" onClick={() => window.location.reload()}>Dobara try karein</button>}
      </div>
    </div>
  );
}
