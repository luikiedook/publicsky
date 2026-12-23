import { useCallback, useEffect, useState } from 'react';
import { isIosDevice } from './format';
import { isStandalonePwa } from './pushClient';
import {
  dismissInstallPrompt,
  isInstallPromptDismissed,
  recordAndLoadVisitCount,
} from './storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallPromptState {
  visitCount: number;
  isInstalled: boolean;
  canInstallNative: boolean;
  isIosInstallable: boolean;
  shouldShowBanner: boolean;
  triggerNativeInstall: () => Promise<boolean>;
  dismissBanner: () => void;
}

export function useInstallPrompt(locationChosen: boolean): InstallPromptState {
  const [visitCount] = useState<number>(() => recordAndLoadVisitCount());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandalonePwa());
  const [deferredEvent, setDeferredEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => isInstallPromptDismissed());

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredEvent(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const triggerNativeInstall = useCallback(async () => {
    if (!deferredEvent) return false;
    try {
      await deferredEvent.prompt();
      const choice = await deferredEvent.userChoice;
      setDeferredEvent(null);
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredEvent]);

  const dismissBanner = useCallback(() => {
    dismissInstallPrompt();
    setDismissed(true);
  }, []);

  const canInstallNative = Boolean(deferredEvent) && !isInstalled;
  const isIosInstallable = isIosDevice() && !isInstalled && !canInstallNative;

  // Show gently starting on the 2nd+ visit after the user has set their location
  const shouldShowBanner =
    locationChosen &&
    visitCount >= 2 &&
    !isInstalled &&
    !dismissed &&
    (canInstallNative || isIosInstallable);

  return {
    visitCount,
    isInstalled,
    canInstallNative,
    isIosInstallable,
    shouldShowBanner,
    triggerNativeInstall,
    dismissBanner,
  };
}
