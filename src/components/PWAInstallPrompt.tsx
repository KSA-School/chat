import {useEffect, useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallPrompt() {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Three-finger simultaneous tap hides the install banner for this session only
  useEffect(() => {
    if (isInstalled || dismissed) return;
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 3) {
        setDismissed(true);
        setShowIOSGuide(false);
      }
    };
    window.addEventListener('touchstart', handleTouchStart, {passive: true});
    return () => window.removeEventListener('touchstart', handleTouchStart);
  }, [isInstalled, dismissed]);

  // Never show once installed or running in standalone mode
  if (isInstalled || dismissed) {
    return null;
  }

  // Only show when browser can install directly or on iOS Safari
  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <div
        role="region"
        aria-label="Install app"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-[380px] bg-white rounded-[16px] p-3.5 shadow-[0_6px_28px_rgba(17,24,39,0.16)] border border-[#E5E7EB] flex items-center gap-3 font-sans animate-panel-in"
      >
        <img
          src="/pwa-192x192.png"
          alt="Photos"
          className="w-[44px] h-[44px] rounded-[12px] shrink-0 object-cover border border-[#E5E7EB]"
        />

        <div className="flex-1 min-w-0">
          <p className="text-[14.5px] font-medium text-[#111827] leading-tight truncate">
            Install Photos
          </p>
          <p className="text-[12px] text-[#6B7280] leading-tight mt-0.5 truncate">
            {isIOS ? 'Add to Home Screen' : 'Get quick access on your device'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowIOSGuide(true);
            }
          }}
          className="shrink-0 h-[36px] px-3.5 rounded-full bg-[#1F2937] hover:bg-[#111827] text-white text-[13px] font-medium flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer whitespace-nowrap"
        >
          {isInstallable ? (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>Install</span>
            </>
          ) : (
            <>
              <Share className="w-3.5 h-3.5" />
              <span>Add</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Close"
          className="shrink-0 w-[30px] h-[30px] rounded-full text-[#6B7280] hover:text-[#111827] hover:bg-black/5 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add to Home Screen"
          onClick={() => setShowIOSGuide(false)}
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 font-sans animate-panel-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[330px] bg-white rounded-[16px] p-6 text-center shadow-xl"
          >
            <img
              src="/pwa-192x192.png"
              alt="Photos"
              className="w-[56px] h-[56px] rounded-[14px] mx-auto mb-3 border border-[#E5E7EB]"
            />
            <h2 className="text-[17px] font-medium text-[#111827] mb-2">
              Install Photos
            </h2>
            <p className="text-[13.5px] leading-[21px] text-[#4B5563] mb-5">
              1. Tap the <strong>Share</strong> button in your browser toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full h-[40px] rounded-full bg-[#1F2937] hover:bg-[#111827] text-white text-[14px] font-medium transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
