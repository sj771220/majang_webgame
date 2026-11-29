import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TileSettingsProvider } from './tiles/index.js';
import { TileGallery } from './TileGallery.js';

document.body.style.cssText = 'margin:0;min-height:100vh;background:#14532d;color:#f0fdf4;font-family:system-ui,sans-serif;';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TileSettingsProvider>
      <TileGallery />
    </TileSettingsProvider>
  </StrictMode>,
);
