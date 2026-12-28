import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { AppProvider } from './state/AppContext';
import './styles.css';

// Service worker : précache l'app shell et le module PDF pour un fonctionnement hors ligne complet.
registerSW({ immediate: true });

const container = document.getElementById('root');
if (!container) throw new Error('Élément racine #root introuvable.');

createRoot(container).render(
  <StrictMode>
    <HashRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </HashRouter>
  </StrictMode>,
);
