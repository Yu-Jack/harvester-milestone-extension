import React from 'react';
import { createRoot } from 'react-dom/client';
import { OptionsView, PlatformProvider } from '@harvester-milestone/ui';
import '@harvester-milestone/ui/styles/options.css';
import { createExtensionAdapter } from './adapter.js';

const adapter = createExtensionAdapter();
createRoot(document.getElementById('root')).render(
  <PlatformProvider adapter={adapter}>
    <OptionsView />
  </PlatformProvider>
);
