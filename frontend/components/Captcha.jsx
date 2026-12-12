'use client';

import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';

// Simple human-check captcha: a small sum, with refresh and read-aloud buttons.
// Usage:
//   const captchaRef = useRef(null);
//   <Captcha ref={captchaRef} />
//   if (!captchaRef.current.validate()) { ...show error... return; }
//   captchaRef.current.refresh();   // after a failed login, to get a new one

function rand(max) {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function makeChallenge() {
  const a = 5 + rand(20);
  const b = 1 + rand(a < 15 ? 20 : a - 1);
  const minus = a >= 15 && rand(2) === 1;
  return {
    text: `${a} ${minus ? '−' : '+'} ${b} = ?`,
    spoken: `${a} ${minus ? 'minus' : 'plus'} ${b}`,
    answer: String(minus ? a - b : a + b),
  };
}

function speak(text) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

const CSS = `
.captcha-box{display:grid;grid-template-columns:1fr 44px;gap:7px;padding:9px;margin-top:12px;border:1px solid #dbe4ea;background:#f7f8f9}
.captcha-question{display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid #dbe4ea;background:#fff;color:#222;font-size:23px;user-select:none}
.captcha-side{display:grid;place-items:center;min-height:42px;padding:0;border:1px solid #dbe4ea;background:#fff;color:#444;cursor:pointer}
.captcha-input{width:100%;min-width:0;padding:9px;border:1px solid #dbe4ea;background:#fff;color:#222;font-size:14px;text-align:center}
`;

const Icon = ({ children }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

const Captcha = forwardRef(function Captcha(_props, ref) {
  const [challenge, setChallenge] = useState(makeChallenge);
  const [value, setValue] = useState('');

  const refresh = useCallback(() => {
    setChallenge(makeChallenge());
    setValue('');
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      validate() {
        const ok = value.trim() === challenge.answer;
        if (!ok) refresh();
        return ok;
      },
      refresh,
    }),
    [value, challenge, refresh]
  );

  return (
    <div className="captcha-box">
      <style>{CSS}</style>
      <div className="captcha-question" aria-live="polite">{challenge.text}</div>
      <button type="button" className="captcha-side" onClick={refresh} aria-label="New question" title="New question">
        <Icon><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M6.5 2v4.5H11" /></Icon>
      </button>
      <input
        className="captcha-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label="Captcha answer"
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 3))}
        placeholder="Answer the question."
      />
      <button type="button" className="captcha-side" onClick={() => speak(challenge.spoken)} aria-label="Listen to the question" title="Listen">
        <Icon><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" /></Icon>
      </button>
    </div>
  );
});

export default Captcha;
