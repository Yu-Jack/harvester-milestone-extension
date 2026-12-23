import React, { createContext, useContext } from 'react';

const PlatformContext = createContext(null);

/**
 * PlatformAdapter shape:
 * {
 *   kind: 'extension' | 'desktop',
 *   getSettings(keys?): Promise<Record<string, any>>,
 *   saveSettings(values): Promise<void>,
 *   loadIssueCache(): Promise<Map>,
 *   saveIssueCache(map): Promise<void>,
 *   onSettingsChanged(listener: (changes) => void): () => void,
 *   openExternal(url): void,
 *   openOptions?(): void,
 *   openInTab?(): void,
 *   getVersion(): string,
 *   reloadApp?(): void,
 *   capabilities: {
 *     openInTab: boolean,
 *     inlineOptions: boolean,
 *     pageScale: boolean,
 *     updateBar: boolean,
 *     fitPopupHeight: boolean,
 *   }
 * }
 */
export function PlatformProvider({ adapter, children }) {
  return <PlatformContext.Provider value={adapter}>{children}</PlatformContext.Provider>;
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
