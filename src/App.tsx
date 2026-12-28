import { useCallback, useEffect, useState } from 'react';
import { FirebaseProvider } from './context/FirebaseContext.tsx';
import {
  readCachedPublicSettings,
  readCachedPublishedPlans,
  subscribePublicSettings,
  subscribePublishedPlans,
} from './services/firestoreService.ts';
import type { PlanDoc, PublicSettingsDoc } from './types/app.ts';
import { HomePage } from './components/HomePage.tsx';
import { AdminPage } from './components/AdminPage.tsx';
import { IntroVideoSplash } from './components/IntroVideoSplash.tsx';

const INTRO_PLAYED_KEY = 'aquakey_intro_played';

function shouldShowIntroInitially(): boolean {
  if (typeof window === 'undefined') return false;
  if (getCurrentRoute() !== '/') return false;
  try {
    return window.sessionStorage.getItem(INTRO_PLAYED_KEY) !== '1';
  } catch {
    return true;
  }
}

type AppRoute = '/' | '/admin' | '/return';

function getCurrentRoute(): AppRoute {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/admin') return '/admin';
  if (pathname === '/return') return '/return';
  return '/';
}

function AppShell() {
  const [route, setRoute] = useState<AppRoute>(getCurrentRoute);
  // Instant Frame-1 hydration from localStorage cache while live Firestore sync runs
  const [settings, setSettings] = useState<PublicSettingsDoc>(() => readCachedPublicSettings());
  const [plans, setPlans] = useState<PlanDoc[]>(() => readCachedPublishedPlans() ?? []);
  const [plansLoading, setPlansLoading] = useState<boolean>(() => readCachedPublishedPlans() === null);
  const [showIntro, setShowIntro] = useState<boolean>(shouldShowIntroInitially);
  const [portalRevealing, setPortalRevealing] = useState<boolean>(false);

  const handleIntroExitStart = useCallback(() => {
    setPortalRevealing(true);
    window.setTimeout(() => {
      setPortalRevealing(false);
    }, 700);
  }, []);

  const handleIntroComplete = useCallback(() => {
    try {
      window.sessionStorage.setItem(INTRO_PLAYED_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setShowIntro(false);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(getCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Real-time Firestore listeners: any admin edit updates the public site instantly without reload
  useEffect(() => {
    let settled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!settled) setPlansLoading(false);
    }, 4000);

    const unsubSettings = subscribePublicSettings(setSettings);
    const unsubPlans = subscribePublishedPlans(
      (list) => {
        settled = true;
        setPlans(list);
        setPlansLoading(false);
      },
      () => {
        settled = true;
        setPlansLoading(false);
      }
    );
    return () => {
      window.clearTimeout(safetyTimer);
      unsubSettings();
      unsubPlans();
    };
  }, []);

  const navigate = useCallback((target: string) => {
    const normalized: AppRoute =
      target === '/admin' ? '/admin' : target.startsWith('/return') ? '/return' : '/';
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setRoute(normalized);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  if (route === '/admin') {
    return <AdminPage settings={settings} onNavigate={navigate} />;
  }

  const introActive = showIntro && route === '/';

  return (
    <>
      <div
        aria-hidden={introActive || undefined}
        className={portalRevealing ? 'animate-portal-reveal' : undefined}
      >
        <HomePage
          settings={settings}
          plans={plans}
          plansLoading={plansLoading}
          isReturnRoute={route === '/return'}
          onNavigate={navigate}
        />
      </div>
      {introActive && (
        <IntroVideoSplash
          onExitStart={handleIntroExitStart}
          onComplete={handleIntroComplete}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <FirebaseProvider>
      <AppShell />
    </FirebaseProvider>
  );
}
