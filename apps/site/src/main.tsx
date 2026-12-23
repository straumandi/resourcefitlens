import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from '../../../packages/ui/shared';
import { Inspector } from '../../../packages/ui/Inspector';
import { initTheme } from '../../../packages/ui/theme';
import '../../../packages/ui/styles.css';
import './site.css';
import { Landing } from './Landing';
initTheme();
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Provider>
      <Landing>
        <Inspector embedded />
      </Landing>
    </Provider>
  </React.StrictMode>,
);
