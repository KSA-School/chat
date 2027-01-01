import {useEffect, useRef, useState} from 'react';
import {ImagePlus, Minus, Plus, RotateCcw, X} from 'lucide-react';
import {compressWallpaperFile} from '../utils/chatStorage';

interface ThemeModalProps {
  currentWallpaper: string;
  currentScale: number;
  darkMode: boolean;
  onBeforePickFile?: () => void;
  onApply: (wallpaper: string, scale: number) => void;
  onClose: () => void;
}

const MIN_SCALE = 40;
const MAX_SCALE = 240;

export function ThemeModal({
  currentWallpaper,
  currentScale,
  darkMode,
  onBeforePickFile,
  onApply,
  onClose,
}: ThemeModalProps) {
  const [draftWallpaper, setDraftWallpaper] = useState(currentWallpaper);
  const [draftScale, setDraftScale] = useState(currentScale || 100);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('অনুগ্রহ করে একটি ছবি ফাইল বেছে নিন।');
      return;
    }
    setIsProcessing(true);
    setError(null);
    try {
      const compressed = await compressWallpaperFile(file);
      setDraftWallpaper(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবিটি লোড করা যায়নি।');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleStepScale = (delta: number) => {
    setDraftScale((prev) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev + delta)));
  };

  const handleReset = () => {
    setDraftWallpaper('');
    setDraftScale(100);
    setError(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="থিম পরিবর্তন"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-panel-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[400px] rounded-[12px] shadow-xl overflow-hidden ${
          darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111B21]'
        }`}
      >
        {/* Top bar */}
        <div
          className={`h-[54px] px-4 flex items-center justify-between text-white ${
            darkMode ? 'bg-[#233138]' : 'bg-[#008069]'
          }`}
        >
          <h2 className="text-[16.5px] font-normal">চ্যাট থিম</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
            aria-hidden="true"
          />

          {/* Live Wallpaper Preview */}
          <div
            className={`relative h-[176px] w-full rounded-[10px] overflow-hidden border flex flex-col justify-end p-3 gap-2 ${
              darkMode
                ? 'border-white/10 wa-wallpaper-dark'
                : 'border-black/10 wa-wallpaper'
            }`}
          >
            {draftWallpaper && (
              <div className="absolute inset-0 overflow-hidden pointer-events-none flex items-center justify-center">
                <img
                  src={draftWallpaper}
                  alt="থিম প্রিভিউ"
                  style={{transform: `scale(${draftScale / 100})`}}
                  className="w-full h-full object-cover transition-transform duration-100"
                />
                <div
                  className={`absolute inset-0 ${
                    darkMode ? 'bg-black/35' : 'bg-black/10'
                  }`}
                />
              </div>
            )}

            <div className="relative z-10 flex justify-start">
              <div
                className={`px-3 py-1.5 rounded-[8px] rounded-tl-none text-[13px] shadow-sm max-w-[75%] ${
                  darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111B21]'
                }`}
              >
                কেমন লাগছে নতুন থিম?
              </div>
            </div>
            <div className="relative z-10 flex justify-end">
              <div
                className={`px-3 py-1.5 rounded-[8px] rounded-tr-none text-[13px] shadow-sm max-w-[75%] ${
                  darkMode ? 'bg-[#005C4B] text-[#E9EDEF]' : 'bg-[#D9FDD3] text-[#111B21]'
                }`}
              >
                অনেক সুন্দর লাগছে!
              </div>
            </div>
          </div>

          {/* Upload Photo Button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => {
                onBeforePickFile?.();
                fileRef.current?.click();
              }}
              className="flex-1 h-[42px] px-4 rounded-[8px] bg-[#00A884] hover:bg-[#008F72] disabled:opacity-60 text-white text-[14.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.99]"
            >
              <ImagePlus className="w-[18px] h-[18px]" />
              <span>{isProcessing ? 'ছবি তৈরি হচ্ছে...' : 'ছবি আপলোড করুন'}</span>
            </button>

            {draftWallpaper && (
              <button
                type="button"
                onClick={handleReset}
                title="ডিফল্ট থিম ফিরিয়ে আনুন"
                aria-label="ডিফল্ট থিম"
                className={`h-[42px] px-3 rounded-[8px] flex items-center justify-center gap-1.5 text-[13.5px] transition-colors cursor-pointer ${
                  darkMode
                    ? 'bg-[#2A3942] hover:bg-[#32434D] text-[#E9EDEF]'
                    : 'bg-[#F0F2F5] hover:bg-[#E4E6E9] text-[#3B4A54]'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>ডিফল্ট</span>
              </button>
            )}
          </div>

          {/* Image Scale / Resize Control (smaller <-> larger) */}
          {draftWallpaper && (
            <div
              className={`rounded-[10px] p-3.5 flex flex-col gap-2.5 ${
                darkMode ? 'bg-[#182229]' : 'bg-[#F5F6F6]'
              }`}
            >
              <div className="flex items-center justify-between text-[13.5px]">
                <span className={darkMode ? 'text-[#D1D7DB]' : 'text-[#3B4A54]'}>
                  ছবির সাইজ (ছোট / বড়)
                </span>
                <span className="font-bold text-[#00A884] tabular-nums">
                  {draftScale}%
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleStepScale(-10)}
                  disabled={draftScale <= MIN_SCALE}
                  aria-label="ছোট করুন"
                  className={`w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40 cursor-pointer transition-colors ${
                    darkMode
                      ? 'bg-[#2A3942] hover:bg-[#344650] text-[#E9EDEF]'
                      : 'bg-white hover:bg-[#E9EDEF] text-[#3B4A54] shadow-xs'
                  }`}
                >
                  <Minus className="w-4 h-4" />
                </button>

                <input
                  type="range"
                  min={MIN_SCALE}
                  max={MAX_SCALE}
                  step={5}
                  value={draftScale}
                  onChange={(e) => setDraftScale(Number(e.target.value))}
                  aria-label="ছবির সাইজ নির্ধারণ"
                  className="flex-1 accent-[#00A884] cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() => handleStepScale(10)}
                  disabled={draftScale >= MAX_SCALE}
                  aria-label="বড় করুন"
                  className={`w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40 cursor-pointer transition-colors ${
                    darkMode
                      ? 'bg-[#2A3942] hover:bg-[#344650] text-[#E9EDEF]'
                      : 'bg-white hover:bg-[#E9EDEF] text-[#3B4A54] shadow-xs'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                {[
                  {label: 'ছোট', value: 70},
                  {label: 'স্বাভাবিক', value: 100},
                  {label: 'বড়', value: 150},
                ].map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setDraftScale(preset.value)}
                    className={`flex-1 py-1 rounded-[6px] text-[12.5px] cursor-pointer transition-colors ${
                      draftScale === preset.value
                        ? 'bg-[#00A884] text-white'
                        : darkMode
                          ? 'bg-[#2A3942] text-[#D1D7DB] hover:bg-[#344650]'
                          : 'bg-white text-[#54656F] hover:bg-[#E9EDEF]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-[13px] text-[#EA0038] text-center">{error}</p>}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={`flex-1 h-[42px] rounded-full text-[14.5px] cursor-pointer transition-colors ${
                darkMode
                  ? 'bg-[#2A3942] hover:bg-[#32434D] text-[#E9EDEF]'
                  : 'bg-[#F0F2F5] hover:bg-[#E4E6E9] text-[#3B4A54]'
              }`}
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => onApply(draftWallpaper, draftScale)}
              className="flex-1 h-[42px] rounded-full bg-[#008069] hover:bg-[#006B58] disabled:opacity-60 text-white text-[14.5px] cursor-pointer transition-colors active:scale-[0.98]"
            >
              সংরক্ষণ করুন
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
