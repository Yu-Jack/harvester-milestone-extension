import React from 'react';
import { createRoot } from 'react-dom/client';
import { MilestoneApp, PlatformProvider } from '@harvester-milestone/ui';
import '@harvester-milestone/ui/styles/app.css';
import { createExtensionAdapter } from './adapter.js';

if (location.hash === '#tab') document.body.classList.add('tab');

const adapter = createExtensionAdapter();
createRoot(document.getElementById('root')).render(
  <PlatformProvider adapter={adapter}>
    <MilestoneApp />
  </PlatformProvider>
);
