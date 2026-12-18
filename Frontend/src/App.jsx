import React, { useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './providers/ThemeProvider';
import { LenisProvider } from './providers/LenisProvider';
import { CartProvider } from './contexts/CartContext';
import { AuthProvider } from './contexts/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import AppRouter from './router/index.jsx';
import UserSplashScreen from './components/common/UserSplashScreen';
import PushNotificationManager from './components/common/PushNotificationManager';
import MessagePopup from './components/common/MessagePopup';
import ScreenGuard from './components/common/ScreenGuard';
import './App.css';

// Below Tailwind's md breakpoint
const MOBILE_QUERY = '(max-width: 767px)';

function App() {
  const [showSplash, setShowSplash] = useState(() => {
    // Check if we've already shown the splash in this session
    if (typeof window !== 'undefined') {
      // The splash is not shown in mobile view (user and vendor apps share it); desktop is unchanged
      if (window.matchMedia(MOBILE_QUERY).matches) return false;
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has('splash')) return true;
      const hasSeen = sessionStorage.getItem('hasSeenSplash');
      if (hasSeen) return false;
      return true;
    }
    return true;
  });

  const handleSplashComplete = () => {
    sessionStorage.setItem('hasSeenSplash', 'true');
    setShowSplash(false);
  };

  return (
    <ThemeProvider>
      <LenisProvider>
        <AuthProvider>
          <CartProvider>
            <ToastProvider>
              <BrowserRouter>
                <div className="min-h-screen bg-theme-card overflow-x-hidden max-w-full">
                  {showSplash && (
                    <UserSplashScreen onComplete={handleSplashComplete} />
                  )}
                  <PushNotificationManager />
                  <MessagePopup />
                  <ScreenGuard />
                  <AppRouter />
                </div>
              </BrowserRouter>
            </ToastProvider>
          </CartProvider>
        </AuthProvider>
      </LenisProvider>
    </ThemeProvider>
  );
}

export default App;
