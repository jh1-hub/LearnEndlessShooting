import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  registerSW({
    immediate: true,
    onNeedRefresh() {
      // Apply updates cleanly on next launch/reload instead of interrupting gameplay
    },
    onNeedReload() {
      // Never force window.location.reload() during an active session
    },
    onOfflineReady() {
      // Offline precache ready
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
