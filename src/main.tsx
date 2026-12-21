import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/app.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary
      fallbackTitle="PublicSky encountered an unexpected error"
      fallbackMessage="Please reload or tap Try Again to restore the weather view."
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
