import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  analyticsPreferencesEventName,
  getAnalyticsConsent,
  setAnalyticsConsent,
} from '../../services/analyticsService';

export const AnalyticsConsentBanner: React.FC = () => {
  const { authReady, role } = useAuth();
  const [consent, setConsent] = useState(getAnalyticsConsent);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const openPreferences = () => {
      setConsent(getAnalyticsConsent());
      setIsOpen(true);
    };

    window.addEventListener(analyticsPreferencesEventName(), openPreferences);
    return () => window.removeEventListener(analyticsPreferencesEventName(), openPreferences);
  }, []);

  if (
    !import.meta.env.PROD ||
    !authReady ||
    (role !== null && role !== 'customer') ||
    !isOpen
  ) {
    return null;
  }

  const chooseConsent = (choice: 'granted' | 'denied') => {
    setAnalyticsConsent(choice);
    setConsent(choice);
    setIsOpen(false);
  };

  return (
    <section
      role="region"
      aria-label="Analytics cookie preferences"
      className="fixed inset-x-3 bottom-3 z-[100] mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 shadow-2xl sm:inset-x-6 sm:bottom-6 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-xl">
          <h2 className="text-sm font-bold text-slate-900">Analytics preferences</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Google Analytics uses cookieless measurement while analytics storage is denied. Allowing
            analytics enables storage for richer reporting. Raw search terms, names, contact details,
            addresses, and payment credentials are not sent. You can change this choice in Cookie Settings.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => chooseConsent('denied')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            {consent === 'granted' ? 'Turn off analytics cookies' : 'Keep cookies off'}
          </button>
          <button
            type="button"
            onClick={() => chooseConsent('granted')}
            className="rounded-lg bg-[#561269] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#460e56]"
          >
            Allow analytics cookies
          </button>
          {consent !== null && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded-lg px-2 py-2 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
              aria-label="Close analytics preferences"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
