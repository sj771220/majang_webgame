import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/gaegu/700.css';
import './ui/theme.css';
import { App } from './App.js';
import { TileSettingsProvider } from './tiles/index.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TileSettingsProvider>
      <App />
    </TileSettingsProvider>
  </StrictMode>,
);
