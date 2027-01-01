import {ArrowLeft, Sparkles} from 'lucide-react';

interface NewYearGreetingScreenProps {
  onBackToPin: () => void;
}

export function NewYearGreetingScreen({onBackToPin}: NewYearGreetingScreenProps) {
  const year = new Date().getFullYear();

  return (
    <div className="h-[100dvh] w-full flex flex-col items-center justify-center p-5 bg-gradient-to-b from-[#FFF8EE] via-[#FDF3E3] to-[#F7E8D0] text-[#2B1D12] font-sans overflow-y-auto">
      <div className="w-full max-w-[360px] bg-white/95 rounded-[22px] p-7 text-center shadow-[0_10px_32px_rgba(120,70,20,0.12)] border border-[#F0D9B5] animate-panel-in">
        <div className="w-[62px] h-[62px] rounded-full bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white mx-auto mb-5 flex items-center justify-center shadow-[0_6px_16px_rgba(217,119,6,0.28)]">
          <Sparkles className="w-[28px] h-[28px]" />
        </div>

        <p className="text-[13px] tracking-[0.14em] uppercase text-[#B45309] font-semibold mb-1.5">
          {year}
        </p>

        <h1 className="text-[26px] font-bold leading-snug text-[#7C2D12] mb-3">
          শুভ নববর্ষ!
        </h1>

        <p className="text-[15.5px] leading-[24px] text-[#57412F] mb-7">
          নতুন বছরের প্রতিটি দিন ভরে উঠুক আনন্দ, সুস্থতা, শান্তি এবং অসংখ্য সুন্দর মুহূর্তে। আপনার ও আপনার পরিবারের সবার জন্য রইল আন্তরিক নববর্ষের শুভেচ্ছা ও ভালোবাসা।
        </p>

        <div className="h-[1px] w-full bg-[#F3E4CE] mb-6" />

        <button
          type="button"
          onClick={onBackToPin}
          className="w-full h-[46px] px-5 rounded-full bg-[#B45309] hover:bg-[#92400E] text-white text-[15px] font-medium flex items-center justify-center gap-2 shadow-[0_4px_12px_rgba(180,83,9,0.25)] transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#7C2D12]"
        >
          <ArrowLeft className="w-[18px] h-[18px]" />
          <span>পাসওয়ার্ড পেজে ফিরে যান</span>
        </button>
      </div>
    </div>
  );
}
