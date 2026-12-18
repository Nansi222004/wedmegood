import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { userApi } from '../../services/userApi';
import Icon from '../ui/Icon';

const CHECK_MS = 30000;

/**
 * Messages from vendors (new quotation, reminders) appear over the customer app like an incoming
 * message. Opening one is the read receipt the vendor sees; "Later" leaves it in Notifications.
 */
const MessagePopup = () => {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = Boolean(isAuthenticated && user?.token && !user?.isGuest && user?.role !== 'admin' && pathname.startsWith('/user'));
  const [queue, setQueue] = useState([]);
  const shown = useRef(new Set());
  const message = active ? queue[0] : null;

  const check = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const res = await userApi.getPopupMessages();
      const fresh = (res.data || []).filter(m => !shown.current.has(m._id));
      if (fresh.length) setQueue(q => [...q, ...fresh.filter(m => !q.some(x => x._id === m._id))]);
    } catch { /* checked again shortly */ }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const first = setTimeout(check, 1500); // let the page settle first
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('user-notifications-updated', check); // a push arrived
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('user-notifications-updated', check);
    };
  }, [active, check]);

  useEffect(() => {
    if (!message || shown.current.has(message._id)) return;
    shown.current.add(message._id);
    userApi.markMessagePopped(message._id).catch(() => {});
  }, [message]);

  if (!message) return null;

  const next = () => setQueue(q => q.slice(1));
  const open = async () => {
    next();
    navigate(message.link || '/user/notifications');
    await userApi.markNotificationRead(message._id).catch(() => {});
    window.dispatchEvent(new CustomEvent('user-notifications-updated'));
  };

  return (
    <div className="fixed inset-x-0 top-0 z-[9995] flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] pointer-events-none">
      <div role="alertdialog" aria-label={message.title} className="pointer-events-auto w-full max-w-md rounded-2xl bg-white border border-[#E5D5DC] shadow-2xl p-4">
        <div className="flex gap-3">
          <span className="h-10 w-10 shrink-0 rounded-full bg-[#551E43] text-white flex items-center justify-center"><Icon name="bell" size="md" /></span>
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-[#2E1026] leading-snug">{message.title}</p>
            <p className="text-[13px] text-[#5C4A57] leading-relaxed mt-1">{message.message}</p>
          </div>
        </div>
        <div className="flex gap-2 mt-3">
          <button type="button" onClick={next} className="flex-1 py-2.5 rounded-xl border border-[#E5D5DC] text-[13px] font-semibold text-[#5C4A57] cursor-pointer">Later</button>
          <button type="button" onClick={open} className="flex-1 py-2.5 rounded-xl bg-[#551E43] text-[13px] font-semibold text-white cursor-pointer">Open</button>
        </div>
        {queue.length > 1 && <p className="mt-2 text-center text-[12px] text-[#7A6876]">{queue.length - 1} more message{queue.length === 2 ? '' : 's'}</p>}
      </div>
    </div>
  );
};

export default MessagePopup;
