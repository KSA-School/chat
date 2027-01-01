import {useCallback, useEffect, useRef, useState} from 'react';
import {Camera, Check, Crop, Minus, Plus, RotateCcw, X} from 'lucide-react';
import {cropAndCompressAvatarDataUrl, readImageFileAsDataUrl} from '../utils/chatStorage';

interface ProfileModalProps {
  defaultAvatarUrl: string;
  myName: string;
  myAvatar?: string;
  partnerName: string;
  partnerAvatar?: string;
  canEditPartner?: boolean;
  initialTab: 'me' | 'partner';
  isSaving: boolean;
  darkMode?: boolean;
  onSaveProfile: (
    target: 'me' | 'partner',
    name: string,
    avatarDataUrl?: string
  ) => Promise<void>;
  onPreviewImage: (url: string, label: string) => void;
  onBeforePickFile?: () => void;
  onClose: () => void;
}

interface AvatarCropSession {
  sourceUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}

const CROP_VIEW_SIZE = 224;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.2;

function clampOffset(
  value: number,
  displayedDimension: number,
  frameSize: number
): number {
  const maxOffset = Math.max(0, (displayedDimension - frameSize) / 2);
  return Math.max(-maxOffset, Math.min(maxOffset, value));
}

export function ProfileModal({
  defaultAvatarUrl,
  myName,
  myAvatar,
  partnerName,
  partnerAvatar,
  canEditPartner = true,
  initialTab,
  isSaving,
  darkMode = false,
  onSaveProfile,
  onPreviewImage,
  onBeforePickFile,
  onClose,
}: ProfileModalProps) {
  const [tab, setTab] = useState<'me' | 'partner'>(
    initialTab === 'partner' && canEditPartner ? 'partner' : 'me'
  );
  const [draftName, setDraftName] = useState(
    initialTab === 'partner' && canEditPartner ? partnerName : myName
  );
  const [draftAvatar, setDraftAvatar] = useState<string | undefined>(
    initialTab === 'partner' && canEditPartner ? partnerAvatar : myAvatar
  );
  const [cropSession, setCropSession] = useState<AvatarCropSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  } | null>(null);

  useEffect(() => {
    if (tab === 'partner' && canEditPartner) {
      setDraftName(partnerName);
      setDraftAvatar(partnerAvatar);
    } else {
      setDraftName(myName);
      setDraftAvatar(myAvatar);
    }
    setCropSession(null);
    setError(null);
  }, [tab, canEditPartner, myName, myAvatar, partnerName, partnerAvatar]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (cropSession) {
          setCropSession(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [cropSession, onClose]);

  const openCropperForSource = useCallback((sourceUrl: string) => {
    setProcessingImage(true);
    setError(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => {
      setProcessingImage(false);
      setError('ছবিটি লোড করা যায়নি।');
    };
    img.onload = () => {
      setProcessingImage(false);
      setCropSession({
        sourceUrl,
        naturalWidth: Math.max(1, img.naturalWidth || img.width),
        naturalHeight: Math.max(1, img.naturalHeight || img.height),
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      });
    };
    img.src = sourceUrl;
  }, []);

  const handlePickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('অনুগ্রহ করে একটি ছবি ফাইল বেছে নিন।');
      return;
    }
    setProcessingImage(true);
    setError(null);
    try {
      const sourceUrl = await readImageFileAsDataUrl(file);
      openCropperForSource(sourceUrl);
    } catch (err) {
      setProcessingImage(false);
      setError(err instanceof Error ? err.message : 'ছবিটি লোড করা যায়নি।');
    }
  };

  const getCropMetrics = (session: AvatarCropSession) => {
    const baseScale = Math.max(
      CROP_VIEW_SIZE / session.naturalWidth,
      CROP_VIEW_SIZE / session.naturalHeight
    );
    const totalScale = baseScale * session.zoom;
    const dispW = session.naturalWidth * totalScale;
    const dispH = session.naturalHeight * totalScale;
    const clampedX = clampOffset(session.offsetX, dispW, CROP_VIEW_SIZE);
    const clampedY = clampOffset(session.offsetY, dispH, CROP_VIEW_SIZE);
    return {totalScale, dispW, dispH, clampedX, clampedY};
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropSession) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const {clampedX, clampedY} = getCropMetrics(cropSession);
    dragStartRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: clampedX,
      originOffsetY: clampedY,
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const activeDrag = dragStartRef.current;
    if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
    const dx = e.clientX - activeDrag.startX;
    const dy = e.clientY - activeDrag.startY;
    setCropSession((prev) => {
      if (!prev) return null;
      const baseScale = Math.max(
        CROP_VIEW_SIZE / prev.naturalWidth,
        CROP_VIEW_SIZE / prev.naturalHeight
      );
      const totalScale = baseScale * prev.zoom;
      const dispW = prev.naturalWidth * totalScale;
      const dispH = prev.naturalHeight * totalScale;
      return {
        ...prev,
        offsetX: clampOffset(activeDrag.originOffsetX + dx, dispW, CROP_VIEW_SIZE),
        offsetY: clampOffset(activeDrag.originOffsetY + dy, dispH, CROP_VIEW_SIZE),
      };
    });
  };

  const handleCropPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current?.pointerId === e.pointerId) {
      dragStartRef.current = null;
    }
  };

  const updateCropZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
    setCropSession((prev) => {
      if (!prev) return null;
      const baseScale = Math.max(
        CROP_VIEW_SIZE / prev.naturalWidth,
        CROP_VIEW_SIZE / prev.naturalHeight
      );
      const totalScale = baseScale * nextZoom;
      const dispW = prev.naturalWidth * totalScale;
      const dispH = prev.naturalHeight * totalScale;
      return {
        ...prev,
        zoom: nextZoom,
        offsetX: clampOffset(prev.offsetX, dispW, CROP_VIEW_SIZE),
        offsetY: clampOffset(prev.offsetY, dispH, CROP_VIEW_SIZE),
      };
    });
  };

  const handleApplyCrop = async () => {
    if (!cropSession) return;
    setProcessingImage(true);
    setError(null);
    try {
      const {totalScale, dispW, dispH, clampedX, clampedY} = getCropMetrics(cropSession);
      const imgLeft = (CROP_VIEW_SIZE - dispW) / 2 + clampedX;
      const imgTop = (CROP_VIEW_SIZE - dispH) / 2 + clampedY;
      const sx = (0 - imgLeft) / totalScale;
      const sy = (0 - imgTop) / totalScale;
      const sSize = CROP_VIEW_SIZE / totalScale;

      const compressed = await cropAndCompressAvatarDataUrl(cropSession.sourceUrl, {
        sx,
        sy,
        sWidth: sSize,
        sHeight: sSize,
      });
      setDraftAvatar(compressed);
      setCropSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবিটি ক্রপ করা যায়নি।');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim().slice(0, 80);
    if (!cleaned) {
      setError('অনুগ্রহ করে একটি নাম লিখুন।');
      return;
    }
    setError(null);
    await onSaveProfile(tab === 'partner' && canEditPartner ? 'partner' : 'me', cleaned, draftAvatar);
  };

  const activeTarget = tab === 'partner' && canEditPartner ? 'partner' : 'me';
  const displayAvatar = draftAvatar || defaultAvatarUrl;
  const activeFieldLabel =
    activeTarget === 'partner' ? `${partnerName || 'অন্য প্রোফাইল'}-এর নাম` : 'আপনার নাম';

  const cropMetrics = cropSession ? getCropMetrics(cropSession) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="প্রোফাইল"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 animate-panel-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[390px] rounded-[12px] shadow-xl overflow-hidden ${
          darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111B21]'
        }`}
      >
        {/* Top bar */}
        <div
          className={`h-[54px] text-white px-4 flex items-center justify-between ${
            darkMode ? 'bg-[#233138]' : 'bg-[#008069]'
          }`}
        >
          <h2 className="text-[16.5px] font-normal">
            {cropSession ? 'ছবির অংশ ঠিক করুন' : 'প্রোফাইল'}
          </h2>
          <button
            type="button"
            onClick={() => (cropSession ? setCropSession(null) : onClose())}
            aria-label="বন্ধ করুন"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented tabs: both users can view & edit BOTH profiles (including admin's) */}
        {canEditPartner && !cropSession && (
          <div
            className={`flex items-center gap-1 p-1.5 mx-4 mt-4 rounded-[8px] ${
              darkMode ? 'bg-[#182229]' : 'bg-[#F0F2F5]'
            }`}
          >
            <button
              type="button"
              onClick={() => setTab('partner')}
              className={`flex-1 py-2 px-3 rounded-[6px] text-[13.5px] transition-colors cursor-pointer truncate ${
                tab === 'partner'
                  ? darkMode
                    ? 'bg-[#2A3942] text-[#00A884] font-bold shadow-sm'
                    : 'bg-white text-[#008069] font-bold shadow-sm'
                  : darkMode
                    ? 'text-[#8696A0] hover:text-[#E9EDEF]'
                    : 'text-[#54656F] hover:text-[#111B21]'
              }`}
            >
              {partnerName}
            </button>
            <button
              type="button"
              onClick={() => setTab('me')}
              className={`flex-1 py-2 px-3 rounded-[6px] text-[13.5px] transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'me'
                  ? darkMode
                    ? 'bg-[#2A3942] text-[#00A884] font-bold shadow-sm'
                    : 'bg-white text-[#008069] font-bold shadow-sm'
                  : darkMode
                    ? 'text-[#8696A0] hover:text-[#E9EDEF]'
                    : 'text-[#54656F] hover:text-[#111B21]'
              }`}
            >
              আমার প্রোফাইল
            </button>
          </div>
        )}

        {cropSession && cropMetrics ? (
          <div className="p-5 flex flex-col items-center gap-4">
            <p
              className={`text-[13px] text-center ${
                darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
              }`}
            >
              আঙুল বা মাউস দিয়ে ছবিটি সরান এবং ছোট-বড় করে দেখার অংশ ঠিক করুন
            </p>

            {/* Circular Crop Preview Stage */}
            <div
              onPointerDown={handleCropPointerDown}
              onPointerMove={handleCropPointerMove}
              onPointerUp={handleCropPointerUp}
              onPointerCancel={handleCropPointerUp}
              className="relative w-[224px] h-[224px] rounded-[14px] overflow-hidden bg-black touch-none select-none cursor-grab active:cursor-grabbing flex items-center justify-center shadow-inner"
            >
              <img
                src={cropSession.sourceUrl}
                alt="ক্রপ প্রিভিউ"
                draggable={false}
                style={{
                  width: `${cropMetrics.dispW}px`,
                  height: `${cropMetrics.dispH}px`,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  transform: `translate3d(${cropMetrics.clampedX}px, ${cropMetrics.clampedY}px, 0)`,
                }}
                className="pointer-events-none select-none shrink-0"
              />
              {/* Circular cut-out mask overlay showing exact profile ring */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full ring-[2px] ring-white/85 shadow-[0_0_0_999px_rgba(0,0,0,0.52)]"
              />
            </div>

            {/* Zoom slider + reset */}
            <div className="w-full flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => updateCropZoom(cropSession.zoom - 0.2)}
                aria-label="ছোট করুন"
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  darkMode ? 'bg-[#2A3942] hover:bg-[#344651]' : 'bg-[#F0F2F5] hover:bg-[#E2E6EA]'
                }`}
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={cropSession.zoom}
                onChange={(e) => updateCropZoom(Number(e.target.value))}
                aria-label="ছবি ছোট বা বড় করুন"
                className="flex-1 accent-[#00A884] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => updateCropZoom(cropSession.zoom + 0.2)}
                aria-label="বড় করুন"
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  darkMode ? 'bg-[#2A3942] hover:bg-[#344651]' : 'bg-[#F0F2F5] hover:bg-[#E2E6EA]'
                }`}
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setCropSession((prev) =>
                    prev ? {...prev, zoom: 1, offsetX: 0, offsetY: 0} : null
                  )
                }
                aria-label="রিসেট করুন"
                title="মাঝখানে আনুন"
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  darkMode ? 'bg-[#2A3942] hover:bg-[#344651]' : 'bg-[#F0F2F5] hover:bg-[#E2E6EA]'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            {error && <p className="text-[13px] text-[#EA0038]">{error}</p>}

            <div className="w-full flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={processingImage}
                onClick={() => setCropSession(null)}
                className={`flex-1 h-[42px] rounded-full text-[14.5px] cursor-pointer transition-colors ${
                  darkMode
                    ? 'bg-[#2A3942] hover:bg-[#344651] text-[#E9EDEF]'
                    : 'bg-[#F0F2F5] hover:bg-[#E4E6E9] text-[#111B21]'
                }`}
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={processingImage}
                onClick={() => void handleApplyCrop()}
                className="flex-1 h-[42px] rounded-full bg-[#00A884] hover:bg-[#008F72] disabled:opacity-60 text-white text-[14.5px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]"
              >
                <Check className="w-4 h-4" />
                <span>{processingImage ? 'অপেক্ষা করুন...' : 'ঠিক আছে'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-6 flex flex-col items-center gap-5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePickAvatar(e)}
              className="hidden"
              aria-hidden="true"
            />

            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    onPreviewImage(
                      displayAvatar,
                      draftName || (activeTarget === 'partner' ? partnerName : 'আমার প্রোফাইল')
                    )
                  }
                  aria-label="প্রোফাইল ছবি বড় করে দেখুন"
                  className="w-[116px] h-[116px] rounded-full overflow-hidden bg-[#DFE5E7] ring-2 ring-[#008069]/25 cursor-pointer block"
                >
                  <img
                    src={displayAvatar}
                    alt={draftName || 'প্রোফাইল ছবি'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </button>

                <button
                  type="button"
                  disabled={processingImage || isSaving}
                  onClick={() => {
                    onBeforePickFile?.();
                    fileRef.current?.click();
                  }}
                  aria-label="ছবি পরিবর্তন করুন"
                  title="ছবি পরিবর্তন করুন"
                  className="absolute bottom-0 right-0 w-[38px] h-[38px] rounded-full bg-[#00A884] hover:bg-[#008F72] text-white shadow-md flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
                >
                  <Camera className="w-[18px] h-[18px]" />
                </button>
              </div>

              {draftAvatar && (
                <button
                  type="button"
                  disabled={processingImage || isSaving}
                  onClick={() => openCropperForSource(draftAvatar)}
                  className={`text-[12.5px] px-3 py-1 rounded-full flex items-center gap-1.5 transition-colors cursor-pointer ${
                    darkMode
                      ? 'text-[#00A884] hover:bg-white/5'
                      : 'text-[#008069] hover:bg-[#F0F2F5]'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>ছবির অংশ রিসাইজ করুন</span>
                </button>
              )}
            </div>

            <div className="w-full flex flex-col gap-1.5">
              <label
                htmlFor="profile-name-input"
                className={`text-[13px] ${darkMode ? 'text-[#00A884]' : 'text-[#008069]'}`}
              >
                {activeFieldLabel}
              </label>
              <input
                id="profile-name-input"
                type="text"
                value={draftName}
                maxLength={80}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setError(null);
                }}
                placeholder="নাম লিখুন"
                className={`w-full h-[44px] px-3.5 rounded-[8px] text-[15.5px] outline-none focus-visible:ring-2 focus-visible:ring-[#008069] ${
                  darkMode
                    ? 'bg-[#2A3942] text-[#E9EDEF] placeholder:text-[#8696A0]'
                    : 'bg-[#F0F2F5] text-[#111B21]'
                }`}
              />
              {processingImage && (
                <p className={`text-[12.5px] ${darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'}`}>
                  ছবি প্রস্তুত হচ্ছে...
                </p>
              )}
              {error && <p className="text-[13px] text-[#EA0038]">{error}</p>}
            </div>

            <button
              type="submit"
              disabled={isSaving || processingImage}
              className="w-full h-[44px] rounded-full bg-[#008069] hover:bg-[#006B58] disabled:opacity-60 text-white text-[15px] transition-colors active:scale-[0.98] cursor-pointer"
            >
              {isSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
