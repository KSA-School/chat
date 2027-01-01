import {useEffect} from 'react';
import {Download, X} from 'lucide-react';
import {ChatMessage} from '../types';
import {formatDateSeparator, formatTime} from '../utils/chatStorage';

interface ImageLightboxProps {
  message: ChatMessage;
  onClose: () => void;
}

export function ImageLightbox({message, onClose}: ImageLightboxProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  if (!message.image) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/92 flex flex-col animate-panel-in"
      role="dialog"
      aria-modal="true"
      aria-label="ছবির পূর্ণ ভিউ"
      onClick={onClose}
    >
      {/* Top bar */}
      <div
        className="h-[60px] shrink-0 px-3 sm:px-5 flex items-center justify-between text-white bg-black/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-[14px] font-medium truncate">
            {formatDateSeparator(message.timestamp)}
          </p>
          <p className="text-[12px] text-white/70 tabular-nums">
            {formatTime(message.timestamp)}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <a
            href={message.image}
            download={message.imageName || `image-${message.timestamp}.jpg`}
            aria-label="ছবি ডাউনলোড করুন"
            title="ডাউনলোড করুন"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors focus-visible:outline-2 focus-visible:outline-[#00A884]"
          >
            <Download className="w-5 h-5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            title="বন্ধ করুন"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A884]"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Centered image */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <img
          src={message.image}
          alt={message.text || message.imageName || 'পাঠানো ছবি'}
          referrerPolicy="no-referrer"
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-full object-contain select-none"
        />
      </div>

      {/* Optional caption */}
      {message.text && (
        <div
          className="shrink-0 px-6 py-4 bg-black/55 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-[15px] text-white max-w-[720px] mx-auto whitespace-pre-wrap break-words">
            {message.text}
          </p>
        </div>
      )}
    </div>
  );
}
