import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const GUARDED = /^\/(user|vendor|team)(\/|$)/;
const COVER_MS = 2500;

/**
 * Screenshots are not allowed in the customer and vendor apps. A web page cannot stop the phone or
 * computer from taking one; what it can do is cover the screen when it sees a screenshot shortcut,
 * and while the app is in the background (so it does not show in the recent-apps view). Fully
 * blocking screenshots needs the installed mobile app.
 */
const ScreenGuard = () => {
  const { pathname } = useLocation();
  const guarded = GUARDED.test(pathname);
  const cover = useRef(null);

  useEffect(() => {
    if (!guarded) return undefined;
    const el = cover.current;
    let timer;
    // Set directly on the element: waiting for a render would be too late
    const show = () => { el.style.display = 'flex'; };
    const hide = () => { if (!document.hidden) el.style.display = 'none'; };
    const onKey = (e) => {
      const printScreen = e.key === 'PrintScreen';
      // Windows: Win+Shift+S. Mac: Cmd+Shift+3, 4 or 5.
      if (!printScreen && !(e.metaKey && e.shiftKey)) return;
      show();
      if (printScreen) navigator.clipboard?.writeText('').catch(() => {});
      clearTimeout(timer);
      timer = setTimeout(hide, COVER_MS);
    };
    const onVisibility = () => (document.hidden ? show() : hide());
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      el.style.display = 'none';
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [guarded]);

  return (
    <div ref={cover} aria-hidden="true" style={{ display: 'none' }} className="fixed inset-0 z-[2147483000] bg-white items-center justify-center p-8 text-center">
      <p className="text-[15px] font-semibold text-slate-800">Screenshots are not allowed in Utsavo</p>
    </div>
  );
};

export default ScreenGuard;
