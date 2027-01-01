import {useCallback, useEffect, useRef, useState} from 'react';
import {Delete, LogOut} from 'lucide-react';

interface PinLockScreenProps {
  isUnlocking: boolean;
  error: string | null;
  showSignOut?: boolean;
  onClearError: () => void;
  onSubmitPin: (pin: string) => Promise<boolean>;
  onSignOut: () => void;
}

const PIN_LENGTH = 4;

const KEYPAD_ROWS: Array<Array<string>> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['C', '0', 'BACK'],
];

export function PinLockScreen({
  isUnlocking,
  error,
  showSignOut = true,
  onClearError,
  onSubmitPin,
  onSignOut,
}: PinLockScreenProps) {
  const [pin, setPin] = useState('');
  const [shakeTick, setShakeTick] = useState(0);
  const pinRef = useRef('');
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const updatePin = useCallback((next: string) => {
    pinRef.current = next;
    setPin(next);
  }, []);

  const triggerSubmit = useCallback(
    async (fullPin: string) => {
      const ok = await onSubmitPin(fullPin);
      if (!ok) {
        setShakeTick((prev) => prev + 1);
        if (resetTimerRef.current !== null) {
          window.clearTimeout(resetTimerRef.current);
        }
        resetTimerRef.current = window.setTimeout(() => {
          resetTimerRef.current = null;
          updatePin('');
        }, 340);
      } else {
        updatePin('');
      }
    },
    [onSubmitPin, updatePin]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (isUnlocking) return;
      if (pinRef.current.length >= PIN_LENGTH) return;
      if (error) onClearError();
      const next = pinRef.current + digit;
      updatePin(next);
      if (next.length === PIN_LENGTH) {
        void triggerSubmit(next);
      }
    },
    [isUnlocking, error, onClearError, updatePin, triggerSubmit]
  );

  const handleBackspace = useCallback(() => {
    if (isUnlocking) return;
    if (pinRef.current.length === 0) return;
    if (error) onClearError();
    updatePin(pinRef.current.slice(0, -1));
  }, [isUnlocking, error, onClearError, updatePin]);

  const handleClear = useCallback(() => {
    if (isUnlocking) return;
    if (error) onClearError();
    updatePin('');
  }, [isUnlocking, error, onClearError, updatePin]);

  // Physical keyboard support (0-9, Backspace, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigit, handleBackspace, handleClear]);

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#F4F5F7] text-[#111827] font-sans">
      <div className="shrink-0 h-[56px] px-4 flex items-center justify-end">
        {showSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="w-[40px] h-[40px] rounded-full text-[#6B7280] hover:text-[#111827] hover:bg-black/5 flex items-center justify-center transition-colors cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-10 overflow-y-auto">
        <div className="w-full max-w-[320px] flex flex-col items-center">
          <h1 className="text-[20px] font-medium tracking-[0.01em] text-[#111827] text-center mb-5">
            Enter PIN
          </h1>

          {/* 4-digit PIN dots */}
          <div
            key={shakeTick}
            className={`flex items-center justify-center gap-4 mb-2 ${
              shakeTick > 0 ? 'animate-pin-shake' : ''
            }`}
            aria-label={`${pin.length} of ${PIN_LENGTH} digits entered`}
          >
            {Array.from({length: PIN_LENGTH}).map((_, index) => {
              const filled = index < pin.length;
              return (
                <span
                  key={index}
                  className={`w-[14px] h-[14px] rounded-full border-2 transition-all duration-150 ${
                    error
                      ? 'border-[#DC2626] bg-[#DC2626]'
                      : filled
                        ? 'border-[#1F2937] bg-[#1F2937] scale-110'
                        : 'border-[#9CA3AF] bg-transparent'
                  }`}
                />
              );
            })}
          </div>

          {/* Inline status / error area (fixed height avoids keypad shift) */}
          <div className="min-h-[30px] flex items-center justify-center text-center mb-4 px-2">
            {isUnlocking ? (
              <p className="text-[13px] text-[#6B7280]">Checking...</p>
            ) : error ? (
              <p className="text-[13px] text-[#DC2626]">{error}</p>
            ) : null}
          </div>

          {/* On-screen English 0-9 numeric keypad */}
          <div
            className="grid grid-cols-3 gap-4 sm:gap-5"
            role="group"
            aria-label="Numeric keypad"
          >
            {KEYPAD_ROWS.flat().map((key) => {
              if (key === 'C') {
                return (
                  <button
                    key="clear"
                    type="button"
                    disabled={isUnlocking || pin.length === 0}
                    onClick={handleClear}
                    aria-label="Clear"
                    className="w-[70px] h-[70px] sm:w-[74px] sm:h-[74px] rounded-full bg-transparent hover:bg-black/5 disabled:opacity-35 text-[#4B5563] text-[18px] font-medium flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[#1F2937]"
                  >
                    C
                  </button>
                );
              }

              if (key === 'BACK') {
                return (
                  <button
                    key="back"
                    type="button"
                    disabled={isUnlocking || pin.length === 0}
                    onClick={handleBackspace}
                    aria-label="Backspace"
                    className="w-[70px] h-[70px] sm:w-[74px] sm:h-[74px] rounded-full bg-transparent hover:bg-black/5 disabled:opacity-35 text-[#4B5563] flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[#1F2937]"
                  >
                    <Delete className="w-[22px] h-[22px]" />
                  </button>
                );
              }

              return (
                <button
                  key={key}
                  type="button"
                  disabled={isUnlocking}
                  onClick={() => handleDigit(key)}
                  aria-label={key}
                  className="w-[70px] h-[70px] sm:w-[74px] sm:h-[74px] rounded-full bg-white hover:bg-[#E5E7EB] disabled:opacity-55 text-[#111827] text-[26px] font-normal tabular-nums flex items-center justify-center shadow-[0_1px_3px_rgba(17,24,39,0.08)] transition-all active:scale-92 active:bg-[#D1D5DB] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[#1F2937]"
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
}
