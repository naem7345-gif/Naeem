import React, { useEffect, useState } from 'react';
import { Download, Share, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { canInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setShowIOSGuide(false);
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [showIOSGuide]);

  if (isInstalled || (!canInstall && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canInstall) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install Rhythma app for offline use"
        className={`inline-flex items-center gap-1.5 rounded-full bg-[#181E21] hover:bg-[#20272A] border border-[#48D990]/35 text-[#48D990] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs sm:text-[13px]'
        } ${className}`}
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>

      {showIOSGuide && (
        <div
          onClick={() => setShowIOSGuide(false)}
          className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="w-full max-w-sm rounded-[18px] bg-[#181E21] border border-white/[0.1] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[10px] bg-[#48D990]/15 border border-[#48D990]/30 flex items-center justify-center">
                  <Download className="w-4 h-4 text-[#48D990]" />
                </div>
                <div>
                  <h2 id="ios-install-title" className="text-base font-bold text-[#F5F6F5]">
                    Install Rhythma
                  </h2>
                  <p className="text-xs text-[#A5ADB0]">Run fullscreen &amp; offline on iOS</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#747F83] hover:text-[#F5F6F5] hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-[#A5ADB0] leading-relaxed">
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-white/[0.08] text-[#F5F6F5] font-semibold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Tap the <Share className="inline w-3.5 h-3.5 text-[#48D990] mx-0.5" />{' '}
                  <strong className="text-[#F5F6F5]">Share</strong> button in Safari.
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-white/[0.08] text-[#F5F6F5] font-semibold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Scroll down and tap <strong className="text-[#F5F6F5]">Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-white/[0.08] text-[#F5F6F5] font-semibold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>Open Rhythma from your Home Screen anytime, even offline.</span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-full bg-[#48D990] hover:bg-[#65E4A4] text-[#0D1113] text-xs font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
