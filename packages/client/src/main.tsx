import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/gaegu/700.css';
import './ui/theme.css';
import { App } from './App.js';
import { TileSettingsProvider } from './tiles/index.js';
import { PrefsProvider } from './settings/PrefsContext.js';
import { soundPlayer } from './sound/player.js';

// 클릭·키 입력 때 오디오 깨우기 (브라우저 자동 재생 제한)
soundPlayer.install();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TileSettingsProvider>
      <PrefsProvider>
        <App />
      </PrefsProvider>
    </TileSettingsProvider>
  </StrictMode>,
);
