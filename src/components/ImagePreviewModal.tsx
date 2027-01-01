import {useEffect, useRef} from 'react';
import {Plus, SendHorizontal, Trash2, X} from 'lucide-react';
import {PendingImage} from '../types';

interface ImagePreviewModalProps {
  images: PendingImage[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onUpdateCaption: (id: string, caption: string) => void;
  onRemoveImage: (id: string) => void;
  onAddMore: () => void;
  onCancel: () => void;
  onSend: () => void;
}

export function ImagePreviewModal({
  images,
  activeIndex,
  onSelectIndex,
  onUpdateCaption,
  onRemoveImage,
  onAddMore,
  onCancel,
  onSend,
}: ImagePreviewModalProps) {
  const captionRef = useRef<HTMLInputElement>(null);
  const current = images[activeIndex] ?? images[0];

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onCancel]);

  useEffect(() => {
    captionRef.current?.focus();
  }, [current?.id]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B141A] flex flex-col animate-panel-in"
      role="dialog"
      aria-modal="true"
      aria-label="ছবি পাঠানোর প্রিভিউ"
    >
      {/* Top toolbar */}
      <div className="h-[60px] shrink-0 px-3 sm:px-5 flex items-center justify-between text-white">
        <button
          type="button"
          onClick={onCancel}
          aria-label="বাতিল করুন"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A884]"
        >
          <X className="w-6 h-6" />
        </button>

        <span className="text-[15px] font-medium truncate">
          {images.length > 1 ? `${activeIndex + 1} / ${images.length} টি ছবি` : 'ছবি পাঠান'}
        </span>

        <button
          type="button"
          onClick={() => onRemoveImage(current.id)}
          aria-label="এই ছবি বাদ দিন"
          title="এই ছবি বাদ দিন"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A884]"
        >
          <Trash2 className="w-5 h-5" />
        </button>
      </div>

      {/* Main image stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-4 py-2 overflow-hidden">
        <img
          src={current.dataUrl}
          alt={current.name || 'প্রিভিউ ছবি'}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full object-contain rounded-[6px] select-none"
        />
      </div>

      {/* Caption bar & thumbnail strip */}
      <div className="shrink-0 bg-[#0B141A] border-t border-white/10 px-3 sm:px-6 pt-3 pb-4">
        <div className="max-w-[760px] mx-auto flex flex-col gap-3">
          {/* Caption input row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSend();
            }}
            className="flex items-center gap-2.5"
          >
            <input
              ref={captionRef}
              type="text"
              value={current.caption}
              onChange={(e) => onUpdateCaption(current.id, e.target.value)}
              placeholder="ক্যাপশন লিখুন (ঐচ্ছিক)..."
              className="flex-1 h-[46px] px-4 rounded-full bg-[#2A3942] text-white placeholder:text-[#8696A0] text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-[#00A884]"
            />

            <button
              type="submit"
              aria-label="ছবি পাঠান"
              className="relative shrink-0 w-[48px] h-[48px] rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <SendHorizontal className="w-5 h-5" />
              {images.length > 1 && (
                <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full bg-white text-[#008069] text-[11px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                  {images.length}
                </span>
              )}
            </button>
          </form>

          {/* Thumbnail strip */}
          <div className="flex items-center justify-center gap-2 overflow-x-auto py-0.5">
            {images.map((img, idx) => (
              <button
                key={img.id}
                type="button"
                onClick={() => onSelectIndex(idx)}
                aria-label={`ছবি ${idx + 1}`}
                className={`shrink-0 w-12 h-12 rounded-[6px] overflow-hidden border-2 transition-opacity cursor-pointer ${
                  idx === activeIndex
                    ? 'border-[#00A884] opacity-100'
                    : 'border-transparent opacity-60 hover:opacity-90'
                }`}
              >
                <img
                  src={img.dataUrl}
                  alt={img.name || `থাম্বনেইল ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}

            <button
              type="button"
              onClick={onAddMore}
              aria-label="আরও ছবি যোগ করুন"
              title="আরও ছবি যোগ করুন"
              className="shrink-0 w-12 h-12 rounded-[6px] border border-white/25 text-white/80 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
