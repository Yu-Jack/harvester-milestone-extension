import React from 'react';
import { createRoot } from 'react-dom/client';
import { MilestoneApp, PlatformProvider } from '@harvester-milestone/ui';
import '@harvester-milestone/ui/styles/app.css';
import '@harvester-milestone/ui/styles/options.css';
import { createDesktopAdapter } from './adapter.js';

const adapter = createDesktopAdapter();
createRoot(document.getElementById('root')).render(
  <PlatformProvider adapter={adapter}>
    <MilestoneApp />
  </PlatformProvider>
);
