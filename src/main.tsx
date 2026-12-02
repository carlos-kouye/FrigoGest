import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { ToastProvider } from './components/Toast.tsx';
import './index.css';
import { ThemeProvider } from './theme.tsx';

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <ThemeProvider>
      <ToastProvider>
        <App />
        <OfflineIndicator />
      </ToastProvider>
    </ThemeProvider>
  </MotionConfig>
);
