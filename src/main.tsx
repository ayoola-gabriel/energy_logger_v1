import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register the auto-updating service worker (caches strictly the static app shell).
registerSW({immediate: true});

createRoot(document.getElementById('root')!).render(<App />);
