import {useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent} from 'react';
import {Globe, Image as ImageIcon, Pencil, Reply, SmilePlus} from 'lucide-react';
import {ChatMessage, RoomMemberRole} from '../types';
import {formatTime} from '../utils/chatStorage';
import {getFirstLink, splitTextWithLinks} from '../utils/linkify';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const LONG_PRESS_MS = 450;
const SWIPE_REPLY_THRESHOLD = 52;
const SWIPE_MAX_OFFSET = 68;

interface MessageBubbleProps {
  message: ChatMessage;
  currentUid: string;
  currentRole: RoomMemberRole;
  showTail: boolean;
  isReactionPickerOpen: boolean;
  isHighlighted: boolean;
  replyTargetImage?: string;
  darkMode?: boolean;
  onOpenReactionPicker: (id: string) => void;
  onCloseReactionPicker: () => void;
  onSelectReaction: (id: string, emoji: string) => void;
  onReply: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  onImageClick: (message: ChatMessage) => void;
}

function DoubleCheckIcon({overImage}: {overImage?: boolean}) {
  return (
    <svg
      viewBox="0 0 16 11"
      width="16"
      height="11"
      className={overImage ? 'text-white' : 'text-[#53BDEB]'}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.071.653a.457.457 0 0 0-.304-.102.493.493 0 0 0-.381.178l-6.19 7.636-2.405-2.272a.463.463 0 0 0-.336-.146.47.47 0 0 0-.343.146l-.311.31a.445.445 0 0 0-.14.337c0 .136.047.25.14.343l2.996 2.996a.724.724 0 0 0 .501.203.697.697 0 0 0 .546-.266l6.646-8.417a.497.497 0 0 0 .108-.299.441.441 0 0 0-.19-.374l-.337-.273Zm3.68 0a.457.457 0 0 0-.304-.102.493.493 0 0 0-.381.178l-6.19 7.636-1.2-1.134-.648.798 1.592 1.592a.724.724 0 0 0 .501.203.697.697 0 0 0 .546-.266l6.646-8.417a.497.497 0 0 0 .108-.299.441.441 0 0 0-.19-.374l-.337-.273Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function MessageBubble({
  message,
  currentUid,
  currentRole,
  showTail,
  isReactionPickerOpen,
  isHighlighted,
  replyTargetImage,
  darkMode = false,
  onOpenReactionPicker,
  onCloseReactionPicker,
  onSelectReaction,
  onReply,
  onEdit,
  onJumpToMessage,
  onImageClick,
}: MessageBubbleProps) {
  const [imageError, setImageError] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const pressTimerRef = useRef<number | null>(null);
  const startPointRef = useRef<{x: number; y: number} | null>(null);
  const isSwipingRef = useRef(false);
  const didLongPressRef = useRef(false);
  const didSwipeRef = useRef(false);
  const pointerTypeRef = useRef<string>('mouse');

  const isMine = message.isMine;
  const timeText = formatTime(message.timestamp);
  const hasImage = Boolean(message.image);
  const hasText = Boolean(message.text && message.text.trim().length > 0);
  const reply = message.replyTo;
  const textSegments = useMemo(
    () => (message.text ? splitTextWithLinks(message.text) : []),
    [message.text]
  );
  const firstLink = useMemo(() => getFirstLink(textSegments), [textSegments]);

  const myReaction = currentRole === 'owner' ? message.ownerReaction : message.memberReaction;
  const reactionsList = [message.ownerReaction, message.memberReaction].filter(
    (r): r is string => Boolean(r)
  );
  const hasReactions = reactionsList.length > 0;
  const uniqueReactions = Array.from(new Set(reactionsList));
  const showReactionCount = reactionsList.length === 2 && uniqueReactions.length === 1;

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const resetGesture = () => {
    clearPressTimer();
    if (isSwipingRef.current && swipeOffset >= SWIPE_REPLY_THRESHOLD) {
      didSwipeRef.current = true;
      onReply(message);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore unsupported vibrate errors
        }
      }
    }
    isSwipingRef.current = false;
    startPointRef.current = null;
    setSwipeOffset(0);
  };

  useEffect(() => {
    return () => clearPressTimer();
  }, []);

  useEffect(() => {
    if (!isReactionPickerOpen) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseReactionPicker();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isReactionPickerOpen, onCloseReactionPicker]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    didLongPressRef.current = false;
    didSwipeRef.current = false;
    isSwipingRef.current = false;
    pointerTypeRef.current = e.pointerType;
    startPointRef.current = {x: e.clientX, y: e.clientY};
    clearPressTimer();

    pressTimerRef.current = window.setTimeout(() => {
      didLongPressRef.current = true;
      onOpenReactionPicker(message.id);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore unsupported vibrate errors
        }
      }
      pressTimerRef.current = null;
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!startPointRef.current) return;
    const dx = e.clientX - startPointRef.current.x;
    const dy = e.clientY - startPointRef.current.y;

    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearPressTimer();
    }

    if (pointerTypeRef.current !== 'mouse' && dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      isSwipingRef.current = true;
      const clamped = Math.min(dx, SWIPE_MAX_OFFSET);
      setSwipeOffset(clamped);
    }
  };

  const handleContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    clearPressTimer();
    onOpenReactionPicker(message.id);
  };

  const handleImageButtonClick = () => {
    if (didLongPressRef.current || didSwipeRef.current) {
      didLongPressRef.current = false;
      didSwipeRef.current = false;
      return;
    }
    if (isReactionPickerOpen) {
      onCloseReactionPicker();
      return;
    }
    onImageClick(message);
  };

  const swipeProgress = Math.min(swipeOffset / SWIPE_REPLY_THRESHOLD, 1);
  const replyAuthorLabel =
    reply?.senderId === currentUid ? 'আপনি' : reply?.senderName || 'আপনি';

  const canEdit = isMine && hasText;

  const actionIcons = (
    <div
      className={`hidden sm:flex items-center gap-0.5 shrink-0 transition-opacity duration-150 absolute top-1/2 -translate-y-1/2 z-20 ${
        isMine ? 'right-full pr-1' : 'left-full pl-1'
      } ${
        isReactionPickerOpen
          ? 'opacity-100'
          : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
      }`}
    >
      {canEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCloseReactionPicker();
            onEdit(message);
          }}
          aria-label="মেসেজ এডিট করুন"
          title="এডিট করুন"
          className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
            darkMode
              ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/10'
              : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
          }`}
        >
          <Pencil className="w-[15px] h-[15px]" />
        </button>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onCloseReactionPicker();
          onReply(message);
        }}
        aria-label="রিপ্লাই দিন"
        title="রিপ্লাই দিন"
        className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
          darkMode
            ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/10'
            : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
        }`}
      >
        <Reply className="w-[17px] h-[17px]" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (isReactionPickerOpen) {
            onCloseReactionPicker();
          } else {
            onOpenReactionPicker(message.id);
          }
        }}
        aria-label="ইমোজি রিঅ্যাকশন দিন"
        title="রিঅ্যাকশন দিন"
        className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
          darkMode
            ? `text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/10 ${
                isReactionPickerOpen ? 'bg-white/10' : ''
              }`
            : `text-[#54656F] hover:text-[#111B21] hover:bg-black/5 ${
                isReactionPickerOpen ? 'bg-black/5' : ''
              }`
        }`}
      >
        <SmilePlus className="w-[17px] h-[17px]" />
      </button>
    </div>
  );

  return (
    <div
      id={`msg-${message.id}`}
      className={`group relative flex ${
        isMine ? 'justify-end origin-bottom-right' : 'justify-start origin-bottom-left'
      } animate-bubble-in rounded-[10px] transition-colors duration-300 ${
        showTail ? 'mt-2' : 'mt-[3px]'
      } ${hasReactions ? 'mb-[16px]' : ''} ${isReactionPickerOpen ? 'z-30' : ''} ${
        isHighlighted ? 'bg-[#00A884]/20 py-1 px-1 -mx-1' : ''
      }`}
    >
      {/* Swipe-to-reply circular indicator */}
      {swipeOffset > 4 && (
        <div
          aria-hidden="true"
          style={{
            opacity: swipeProgress,
            transform: `translateY(-50%) scale(${0.7 + swipeProgress * 0.3})`,
          }}
          className="absolute left-2 top-1/2 w-8 h-8 rounded-full bg-black/15 text-white flex items-center justify-center pointer-events-none"
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      <div
        style={{
          transform: swipeOffset > 0 ? `translateX(${swipeOffset}px)` : undefined,
          transition: isSwipingRef.current
            ? 'none'
            : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="relative flex items-center max-w-[85%] sm:max-w-[75%] md:max-w-[68%] lg:max-w-[65%] min-w-0"
      >
        {isMine && actionIcons}

        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={resetGesture}
          onPointerCancel={resetGesture}
          onPointerLeave={() => {
            if (!isSwipingRef.current) clearPressTimer();
          }}
          onContextMenu={handleContextMenu}
          style={{WebkitTouchCallout: 'none', touchAction: 'pan-y'}}
          className={`relative min-w-0 max-w-full select-none rounded-[8px] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] transition-transform duration-150 ${
            darkMode ? 'text-[#E9EDEF]' : 'text-[#111B21]'
          } ${
            isMine
              ? `${darkMode ? 'bg-[#005C4B]' : 'bg-[#D9FDD3]'} ${showTail ? 'rounded-tr-none' : ''}`
              : `${darkMode ? 'bg-[#202C33]' : 'bg-white'} ${showTail ? 'rounded-tl-none' : ''}`
          } ${hasImage || message.hasImage ? 'p-[3px]' : 'px-[9px] pt-[6px] pb-[7px]'} ${
            isReactionPickerOpen ? 'scale-[1.015] shadow-[0_2px_8px_rgba(11,20,26,0.18)]' : ''
          }`}
        >
          {/* Floating WhatsApp emoji reaction + reply toolbar */}
          {isReactionPickerOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              role="toolbar"
              aria-label="ইমোজি রিঅ্যাকশন ও রিপ্লাই"
              className={`absolute -top-[50px] ${
                isMine ? 'right-0' : 'left-0'
              } z-40 flex items-center gap-0.5 rounded-full px-2 py-1 shadow-[0_4px_16px_rgba(11,20,26,0.28)] animate-reaction-pop whitespace-nowrap ${
                darkMode ? 'bg-[#233138]' : 'bg-white'
              }`}
            >
              {REACTION_EMOJIS.map((emoji) => {
                const isSelected = myReaction === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onSelectReaction(message.id, emoji)}
                    aria-label={`${emoji} রিঅ্যাকশন`}
                    aria-pressed={isSelected}
                    className={`w-[36px] h-[36px] rounded-full text-[22px] flex items-center justify-center transition-transform duration-150 hover:scale-125 active:scale-95 cursor-pointer ${
                      isSelected
                        ? darkMode
                          ? 'bg-[#005C4B]'
                          : 'bg-[#D9FDD3]'
                        : darkMode
                          ? 'hover:bg-[#182229]'
                          : 'hover:bg-[#F0F2F5]'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}

              <span
                className={`w-[1px] h-5 mx-1 ${darkMode ? 'bg-white/15' : 'bg-[#E9EDEF]'}`}
                aria-hidden="true"
              />

              <button
                type="button"
                onClick={() => {
                  onCloseReactionPicker();
                  onReply(message);
                }}
                aria-label="রিপ্লাই দিন"
                title="রিপ্লাই দিন"
                className={`w-[36px] h-[36px] rounded-full flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                  darkMode
                    ? 'text-[#00A884] hover:bg-[#182229]'
                    : 'text-[#008069] hover:bg-[#F0F2F5]'
                }`}
              >
                <Reply className="w-[19px] h-[19px]" />
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseReactionPicker();
                    onEdit(message);
                  }}
                  aria-label="মেসেজ এডিট করুন"
                  title="এডিট করুন"
                  className={`w-[36px] h-[36px] rounded-full flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                    darkMode
                      ? 'text-[#00A884] hover:bg-[#182229]'
                      : 'text-[#008069] hover:bg-[#F0F2F5]'
                  }`}
                >
                  <Pencil className="w-[17px] h-[17px]" />
                </button>
              )}
            </div>
          )}

          {/* Authentic WhatsApp bubble tail */}
          {showTail && isMine && (
            <svg
              viewBox="0 0 8 13"
              width="8"
              height="13"
              className={`absolute top-0 -right-[8px] pointer-events-none ${
                darkMode ? 'text-[#005C4B]' : 'text-[#D9FDD3]'
              }`}
              aria-hidden="true"
            >
              <path
                opacity="0.13"
                d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z"
                fill="#0b141a"
              />
              <path
                d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z"
                fill="currentColor"
              />
            </svg>
          )}
          {showTail && !isMine && (
            <svg
              viewBox="0 0 8 13"
              width="8"
              height="13"
              className={`absolute top-0 -left-[8px] pointer-events-none ${
                darkMode ? 'text-[#202C33]' : 'text-white'
              }`}
              aria-hidden="true"
            >
              <path
                opacity="0.13"
                d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z"
                fill="#0b141a"
              />
              <path
                d="M1.533 2.568L8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"
                fill="currentColor"
              />
            </svg>
          )}

          {/* Quoted reply preview inside bubble */}
          {reply && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (didLongPressRef.current || didSwipeRef.current) {
                  didLongPressRef.current = false;
                  didSwipeRef.current = false;
                  return;
                }
                onJumpToMessage(reply.id);
              }}
              className={`w-full min-w-0 text-left flex items-stretch justify-between gap-2 transition-colors rounded-[6px] overflow-hidden border-l-[3.5px] border-[#00A884] cursor-pointer ${
                isMine
                  ? darkMode
                    ? 'bg-[#025144] hover:bg-[#02473B]'
                    : 'bg-[#C8F0C2] hover:bg-[#BEE9B7]'
                  : darkMode
                    ? 'bg-[#182229] hover:bg-[#141D23]'
                    : 'bg-[#F0F2F5] hover:bg-[#E7EAEE]'
              } ${hasImage || message.hasImage ? 'mb-[4px]' : 'mb-[5px]'}`}
            >
              <div className="min-w-0 flex-1 px-2.5 py-1.5">
                <p
                  className={`text-[12.5px] font-bold leading-[18px] truncate ${
                    darkMode ? 'text-[#25D366]' : 'text-[#067D62]'
                  }`}
                >
                  {replyAuthorLabel}
                </p>
                <p
                  className={`text-[13px] leading-[19px] flex items-start gap-1.5 mt-0.5 ${
                    darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
                  }`}
                >
                  {reply.hasImage && <ImageIcon className="w-3.5 h-3.5 shrink-0 mt-[3px]" />}
                  <span className="min-w-0 break-words whitespace-pre-wrap line-clamp-3">
                    {reply.text ? reply.text : reply.hasImage ? 'ছবি' : 'মেসেজ'}
                  </span>
                </p>
              </div>
              {reply.hasImage && replyTargetImage && (
                <img
                  src={replyTargetImage}
                  alt="রিপ্লাই করা ছবি"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-[48px] h-auto min-h-[48px] object-cover shrink-0"
                />
              )}
            </button>
          )}

          {(hasImage || message.hasImage) && (
            <div
              className={`relative overflow-hidden rounded-[6px] ${
                isMine ? 'bg-[#C8ECC3]' : 'bg-[#F0F2F5]'
              }`}
            >
              {!hasImage ? (
                <div className="w-[240px] h-[180px] flex items-center justify-center text-[#54656F] text-[13.5px] animate-pulse">
                  <span>ছবি লোড হচ্ছে...</span>
                </div>
              ) : !imageError && message.image ? (
                <button
                  type="button"
                  onClick={handleImageButtonClick}
                  className="block w-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069]"
                  aria-label={message.text ? `ছবি বড় করে দেখুন: ${message.text}` : 'ছবি বড় করে দেখুন'}
                >
                  <img
                    src={message.image}
                    alt={message.text || message.imageName || 'পাঠানো ছবি'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setImageError(true)}
                    className="block w-full max-w-[330px] max-h-[380px] min-w-[160px] object-cover transition-transform duration-200 hover:scale-[1.01]"
                  />
                </button>
              ) : (
                <div className="w-[240px] h-[160px] flex flex-col items-center justify-center px-4 text-center text-[#54656F] text-sm">
                  <span>ছবিটি দেখানো যাচ্ছে না</span>
                </div>
              )}

              {/* Time overlaid on bottom-right of image when there is no caption */}
              {!hasText && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-black/55 via-black/20 to-transparent flex items-end justify-end gap-[3px] px-2 pb-[5px]">
                  <span className="text-[11px] leading-none text-white tabular-nums drop-shadow-sm">
                    {timeText}
                  </span>
                  {isMine && <DoubleCheckIcon overImage />}
                </div>
              )}
            </div>
          )}

          {hasText && (
            <div
              className={
                hasImage || message.hasImage ? 'px-[6px] pt-[5px] pb-[4px] max-w-[330px]' : 'min-w-[80px]'
              }
            >
              {firstLink && (
                <a
                  href={firstLink.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (didLongPressRef.current || didSwipeRef.current) {
                      e.preventDefault();
                      didLongPressRef.current = false;
                      didSwipeRef.current = false;
                    }
                  }}
                  className={`mb-1.5 flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 transition-colors w-full min-w-0 cursor-pointer ${
                    isMine
                      ? darkMode
                        ? 'bg-[#025144] hover:bg-[#02473B]'
                        : 'bg-[#C8F0C2] hover:bg-[#BEE9B7]'
                      : darkMode
                        ? 'bg-[#182229] hover:bg-[#141D23]'
                        : 'bg-[#F0F2F5] hover:bg-[#E7EAEE]'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-[#2A3942] text-[#53BDEB]' : 'bg-white/85 text-[#027EB5]'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1 flex flex-col">
                    <span
                      className={`text-[13px] font-bold leading-[17px] truncate ${
                        darkMode ? 'text-[#E9EDEF]' : 'text-[#111B21]'
                      }`}
                    >
                      {firstLink.host}
                    </span>
                    <span
                      className={`text-[12px] leading-[16px] truncate ${
                        darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
                      }`}
                    >
                      {firstLink.href}
                    </span>
                  </span>
                </a>
              )}
              <p
                className={`text-[15.5px] leading-[22px] whitespace-pre-wrap break-words ${
                  darkMode ? 'text-[#E9EDEF]' : 'text-[#111B21]'
                }`}
              >
                {textSegments.map((seg, idx) =>
                  seg.type === 'link' && seg.href ? (
                    <a
                      key={`${seg.href}-${idx}`}
                      href={seg.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (didLongPressRef.current || didSwipeRef.current) {
                          e.preventDefault();
                          didLongPressRef.current = false;
                          didSwipeRef.current = false;
                        }
                      }}
                      className={`underline break-all cursor-pointer ${
                        darkMode
                          ? 'text-[#53BDEB] decoration-[#53BDEB]/50 hover:decoration-[#53BDEB]'
                          : 'text-[#027EB5] decoration-[#027EB5]/50 hover:decoration-[#027EB5]'
                      }`}
                    >
                      {seg.value}
                    </a>
                  ) : (
                    <span key={idx}>{seg.value}</span>
                  )
                )}
                <span
                  className={`inline-block h-[1px] ${
                    message.edited
                      ? isMine
                        ? 'w-[122px]'
                        : 'w-[104px]'
                      : isMine
                        ? 'w-[74px]'
                        : 'w-[56px]'
                  }`}
                  aria-hidden="true"
                />
              </p>
              <div className="float-right -mt-[14px] flex items-center gap-[4px] ml-2 select-none">
                {message.edited && (
                  <span
                    className={`text-[11px] leading-none italic ${
                      darkMode ? 'text-[#8696A0]' : 'text-[#667781]'
                    }`}
                  >
                    সম্পাদিত
                  </span>
                )}
                <span
                  className={`text-[11px] leading-none tabular-nums ${
                    darkMode ? 'text-[#8696A0]' : 'text-[#667781]'
                  }`}
                >
                  {timeText}
                </span>
                {isMine && <DoubleCheckIcon />}
              </div>
              <div className="clear-both" />
            </div>
          )}

          {/* Attached reaction badge supporting both users' reactions */}
          {hasReactions && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenReactionPicker(message.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label={`রিঅ্যাকশন: ${uniqueReactions.join(' ')}`}
              className={`absolute -bottom-[14px] ${
                isMine ? 'right-2' : 'left-2'
              } h-[24px] min-w-[26px] px-[6px] rounded-full shadow-[0_1px_2px_rgba(11,20,26,0.28)] flex items-center justify-center gap-0.5 text-[14px] leading-none cursor-pointer hover:scale-105 transition-transform animate-reaction-pop ${
                darkMode ? 'bg-[#233138]' : 'bg-white'
              }`}
            >
              {uniqueReactions.map((emoji) => (
                <span key={emoji}>{emoji}</span>
              ))}
              {showReactionCount && (
                <span
                  className={`text-[11.5px] tabular-nums ml-0.5 ${
                    darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
                  }`}
                >
                  2
                </span>
              )}
            </button>
          )}
        </div>

        {!isMine && actionIcons}
      </div>
    </div>
  );
}
