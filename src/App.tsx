import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  ChevronDown,
  Image as ImageIcon,
  ImagePlus,
  KeyRound,
  Lock,
  Moon,
  MoreVertical,
  Palette,
  Pencil,
  SendHorizontal,
  Smile,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  ALLOWED_REACTIONS,
  auth,
  browserPopupRedirectResolver,
  db,
  FIXED_HOST_EMAIL,
  googleProvider,
  handleFirestoreError,
  isFixedHostEmail,
  MAX_IMAGE_NAME_LENGTH,
  MAX_REPLY_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  OperationType,
} from './firebase';
import {
  ChatMessage,
  PendingImage,
  RoomMemberInfo,
  RoomMemberRole,
} from './types';
import {
  compressImageFile,
  createMessageId,
  deriveHostGuestRoomId,
  FIXED_ACCESS_PIN,
  formatDateSeparator,
  formatLastSeen,
  getDateKey,
  getSafeDisplayName,
  sanitizeImageName,
} from './utils/chatStorage';
import {MessageBubble} from './components/MessageBubble';
import {ImagePreviewModal} from './components/ImagePreviewModal';
import {ImageLightbox} from './components/ImageLightbox';
import {ProfileModal} from './components/ProfileModal';
import {PinLockScreen} from './components/PinLockScreen';
import {NewYearGreetingScreen} from './components/NewYearGreetingScreen';
import {ThemeModal} from './components/ThemeModal';
import {
  clearAllNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  showDiscreetNotification,
  type AppNotificationPermission,
} from './utils/notifications';
import {
  MESSAGE_OFFLINE_DELAY_MS,
  computeMessageSignature,
  getCachedMessageMeta,
  hasCachedRoomData,
  loadCachedRoomMembers,
  loadCachedRoomMessages,
  saveCachedMessage,
  saveCachedRoomMembers,
  type CachedMessageMeta,
} from './utils/offlineStore';
import {playPartnerTypingSound, playReceiveSound, playSendSound} from './utils/sounds';

const DEFAULT_AVATAR_URL = '/src/assets/images/girl_chat_avatar_1798796161037.jpg';
const DEFAULT_ADMIN_NAME = 'রোবট';
const INITIAL_VISIBLE_COUNT = 20;
const LOAD_MORE_STEP = 20;
const LIVE_MESSAGES_LIMIT = 50;
const OLDER_PAGE_SIZE = 40;
const BG_NOTIFY_LIMIT = 20;
const TYPING_THROTTLE_MS = 2500;
const TYPING_IDLE_CLEAR_MS = 3000;
const TYPING_STALE_MS = 9000;
const ONLINE_HEARTBEAT_MS = 45000;
const ONLINE_STALE_MS = 95000;

const QUICK_EMOJIS = [
  '😀', '😂', '🥹', '😍', '🥰', '😎', '🤔', '😅',
  '😊', '🙏', '👍', '👏', '❤️', '🔥', '✨', '🎉',
  '😢', '😮', '🤝', '💯', '👌', '🥳', '😴', '🤗',
  '📸', '☕', '🌟', '💐', '✅', '🚀', '💬', '🌈',
];

const PIN_LOCK_STORAGE_KEY = 'chat_pin_lock_enabled_v1';
const DARK_MODE_STORAGE_KEY = 'chat_dark_mode_v1';
const THEME_WALLPAPER_STORAGE_KEY = 'chat_theme_wallpaper_v1';
const THEME_SCALE_STORAGE_KEY = 'chat_theme_scale_v1';
const ROOM_THEME_CACHE_PREFIX = 'chat_room_theme_v1_';
const LAST_NOTIFY_ROOM_PREFIX = 'chat_last_notify_room_v1_';

function isOutsideApp(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'hidden' || !document.hasFocus();
}

interface HostRoomSummary {
  roomId: string;
  guestId: string;
  guestName: string;
  updatedAt: number;
}

function extractMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const ts = value as Timestamp;
    if (typeof ts.toMillis === 'function') {
      return ts.toMillis();
    }
  }
  return 0;
}

function mapDocToChatMessage(
  docSnap: QueryDocumentSnapshot<DocumentData>,
  roomId: string,
  currentUid: string
): ChatMessage {
  const data = docSnap.data();
  const senderId = String(data.senderId || '');
  const hasImage = Boolean(data.hasImage);
  const replyData =
    data.replyTo && typeof data.replyTo === 'object' && typeof data.replyTo.id === 'string'
      ? {
          id: data.replyTo.id as string,
          senderId:
            typeof data.replyTo.senderId === 'string' ? data.replyTo.senderId : undefined,
          senderName:
            typeof data.replyTo.senderName === 'string' ? data.replyTo.senderName : undefined,
          text: typeof data.replyTo.text === 'string' ? data.replyTo.text : undefined,
          hasImage: Boolean(data.replyTo.hasImage),
        }
      : undefined;

  const createdMs = extractMillis(data.createdAt);

  return {
    id: docSnap.id,
    roomId,
    senderId,
    senderName: typeof data.senderName === 'string' ? data.senderName : 'ব্যবহারকারী',
    isMine: senderId === currentUid,
    text: typeof data.text === 'string' ? data.text : undefined,
    hasImage,
    imageName: typeof data.imageName === 'string' ? data.imageName : undefined,
    edited: Boolean(data.edited),
    ownerReaction: typeof data.ownerReaction === 'string' ? data.ownerReaction : undefined,
    memberReaction: typeof data.memberReaction === 'string' ? data.memberReaction : undefined,
    replyTo: replyData,
    timestamp: createdMs || Date.now(),
  };
}

function detectTouchMobile(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    );
  } catch {
    return false;
  }
}

function buildReplyPayload(message: ChatMessage | null) {
  if (!message) return undefined;
  const trimmed = message.text?.trim();
  const payload: {
    id: string;
    senderId: string;
    senderName: string;
    text?: string;
    hasImage?: boolean;
  } = {
    id: message.id,
    senderId: message.senderId,
    senderName: message.senderName.slice(0, 80),
  };
  if (trimmed && trimmed.length > 0) {
    payload.text = trimmed.slice(0, MAX_REPLY_TEXT_LENGTH);
  }
  if (message.hasImage || message.image) {
    payload.hasImage = true;
  }
  return payload;
}

export default function App() {
  const isMobileInput = useMemo(() => detectTouchMobile(), []);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Appearance & PIN lock preferences
  const [pinLockEnabled, setPinLockEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PIN_LOCK_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DARK_MODE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [themeWallpaper, setThemeWallpaper] = useState<string>(() => {
    try {
      return localStorage.getItem(THEME_WALLPAPER_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [themeScale, setThemeScale] = useState<number>(() => {
    try {
      const parsed = Number(localStorage.getItem(THEME_SCALE_STORAGE_KEY));
      if (!Number.isFinite(parsed) || parsed <= 0) return 100;
      return Math.max(40, Math.min(240, parsed));
    } catch {
      return 100;
    }
  });

  // Room & lock state
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => !pinLockEnabled);
  const [showNewYearGreeting, setShowNewYearGreeting] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [pendingPin, setPendingPin] = useState<string | null>(null);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [roomActionLoading, setRoomActionLoading] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [members, setMembers] = useState<RoomMemberInfo[]>([]);
  const [hostAlias, setHostAlias] = useState<{displayName: string; avatarDataUrl?: string} | null>(
    null
  );
  const [hostRooms, setHostRooms] = useState<HostRoomSummary[]>([]);
  const [hostRoomsLoaded, setHostRoomsLoaded] = useState(false);
  const [selectedHostRoomId, setSelectedHostRoomId] = useState<string | null>(null);
  const [showHostRoomsModal, setShowHostRoomsModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [notifyRoomId, setNotifyRoomId] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] =
    useState<AppNotificationPermission>(() => getNotificationPermission());
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('chat_notifications_enabled_v1');
      if (stored === 'false') return false;
      if (stored === 'true') return true;
      return getNotificationPermission() === 'granted';
    } catch {
      return getNotificationPermission() === 'granted';
    }
  });
  const notificationsActive =
    notificationsEnabled && notificationPermission === 'granted';
  const notificationsActiveRef = useRef(notificationsActive);
  notificationsActiveRef.current = notificationsActive;
  const notifiedMessageIdsRef = useRef<Set<string>>(new Set());
  const lastActiveAtRef = useRef<number>(Date.now());
  const lastSelfWriteAtRef = useRef<number>(0);
  const hostRoomUpdatedAtMapRef = useRef<Map<string, number>>(new Map());
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileInitialTab, setProfileInitialTab] = useState<'me' | 'partner'>('partner');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());

  // Chat state
  const [rawMessages, setRawMessages] = useState<ChatMessage[]>([]);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreRemote, setHasMoreRemote] = useState(false);
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [firestoreFatalError, setFirestoreFatalError] = useState<Error | null>(null);

  // Composer & UI state
  const [draft, setDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const [lightboxMessage, setLightboxMessage] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [activeReactionId, setActiveReactionId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const typingIdleTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef(0);
  const isTypingSentRef = useRef(false);
  const fetchingMediaIdsRef = useRef<Set<string>>(new Set());
  const didInitialScrollRef = useRef(false);
  const prevScrollHeightRef = useRef<number | null>(null);
  const prevClientHeightRef = useRef<number | null>(null);
  const keyboardSyncTimersRef = useRef<number[]>([]);
  const lastMessageCountRef = useRef(0);
  const nearBottomRef = useRef(true);
  const suppressBlurLockRef = useRef(false);
  const pendingSharedRef = useRef<string | null>(null);
  const cachedMetaRef = useRef<Map<string, CachedMessageMeta>>(new Map());
  const cachedMetaRoomRef = useRef<string | null>(null);
  const [cachedMetaReadyRoom, setCachedMetaReadyRoom] = useState<string | null>(null);
  const offlineSaveTimersRef = useRef<Map<string, number>>(new Map());
  const offlineMediaFetchingRef = useRef<Set<string>>(new Set());
  const offlineMembersSavedRef = useRef(false);
  const hasLiveMessagesRef = useRef(false);
  const hasLiveMembersRef = useRef(false);
  const rawMessagesRef = useRef<ChatMessage[]>([]);
  const mediaMapRef = useRef<Record<string, string>>({});
  const membersRef = useRef<RoomMemberInfo[]>([]);
  const liveMessagesRef = useRef<ChatMessage[]>([]);
  const olderMessagesRef = useRef<ChatMessage[]>([]);
  const cachedMessagesRef = useRef<ChatMessage[]>([]);
  const oldestLiveCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const oldestPagedCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const isFetchingRemoteOlderRef = useRef(false);
  const activeRoomIdRef = useRef<string | null>(null);
  const prevPartnerTypingRef = useRef(false);

  rawMessagesRef.current = rawMessages;
  mediaMapRef.current = mediaMap;
  membersRef.current = members;
  activeRoomIdRef.current = activeRoomId;

  const recomputeMergedMessages = useCallback((): ChatMessage[] => {
    const merged = new Map<string, ChatMessage>();
    // Layer order: cached (lowest) -> older remote pages -> live snapshot (highest priority)
    for (const msg of cachedMessagesRef.current) {
      merged.set(msg.id, msg);
    }
    for (const msg of olderMessagesRef.current) {
      merged.set(msg.id, msg);
    }
    for (const msg of liveMessagesRef.current) {
      merged.set(msg.id, msg);
    }
    const sorted = Array.from(merged.values()).sort((a, b) =>
      a.timestamp !== b.timestamp ? a.timestamp - b.timestamp : a.id.localeCompare(b.id)
    );
    setRawMessages(sorted);
    return sorted;
  }, []);

  const patchLocalMessage = useCallback(
    (msgId: string, updater: (msg: ChatMessage) => ChatMessage) => {
      let changed = false;
      const apply = (list: ChatMessage[]) =>
        list.map((m) => {
          if (m.id !== msgId) return m;
          changed = true;
          return updater(m);
        });
      cachedMessagesRef.current = apply(cachedMessagesRef.current);
      olderMessagesRef.current = apply(olderMessagesRef.current);
      liveMessagesRef.current = apply(liveMessagesRef.current);
      if (changed) {
        recomputeMergedMessages();
      }
    },
    [recomputeMergedMessages]
  );

  if (firestoreFatalError) {
    throw firestoreFatalError;
  }

  const uid = user?.uid ?? null;
  const isHost = useMemo(() => isFixedHostEmail(user?.email), [user?.email]);
  const fallbackName = useMemo(
    () =>
      isHost
        ? hostAlias?.displayName || DEFAULT_ADMIN_NAME
        : getSafeDisplayName(user?.displayName, user?.email),
    [isHost, hostAlias?.displayName, user?.displayName, user?.email]
  );

  const currentMember = useMemo(
    () => members.find((m) => m.userId === uid) ?? null,
    [members, uid]
  );
  const currentRole: RoomMemberRole = currentMember?.role ?? (isHost ? 'owner' : 'member');
  const myDisplayName = currentMember?.displayName || fallbackName;
  const myAvatarUrl = currentMember?.avatarDataUrl ?? (isHost ? hostAlias?.avatarDataUrl : undefined);
  const partnerMember = useMemo(
    () => members.find((m) => m.userId !== uid) ?? null,
    [members, uid]
  );
  const activeHostRoomSummary = useMemo(
    () => hostRooms.find((r) => r.roomId === activeRoomId) ?? null,
    [hostRooms, activeRoomId]
  );

  // Header shows partner's synced profile (host defaults to রোবট for guests)
  const partnerDisplayName = partnerMember
    ? partnerMember.displayName
    : isHost
      ? activeHostRoomSummary?.guestName || 'ব্যবহারকারী'
      : hostAlias?.displayName || DEFAULT_ADMIN_NAME;
  const partnerAvatarUrl = partnerMember
    ? partnerMember.avatarDataUrl
    : !isHost
      ? hostAlias?.avatarDataUrl
      : undefined;
  const headerAvatarSrc =
    partnerAvatarUrl ||
    (partnerMember
      ? DEFAULT_AVATAR_URL
      : !isHost
        ? DEFAULT_AVATAR_URL
        : myAvatarUrl || DEFAULT_AVATAR_URL);
  const headerTitle = partnerDisplayName;

  const isPartnerTyping = Boolean(
    partnerMember?.isTyping &&
      partnerMember.typingUpdatedAt &&
      clockNow - partnerMember.typingUpdatedAt < TYPING_STALE_MS
  );

  // Play ONE single subtle sound on the receiver's side when partner begins typing
  useEffect(() => {
    const wasTyping = prevPartnerTypingRef.current;
    prevPartnerTypingRef.current = isPartnerTyping;
    if (!wasTyping && isPartnerTyping && !isOutsideApp()) {
      playPartnerTypingSound();
    }
  }, [isPartnerTyping]);

  const isPartnerOnline = Boolean(
    partnerMember?.isOnline &&
      partnerMember.lastSeenAt &&
      clockNow - partnerMember.lastSeenAt < ONLINE_STALE_MS
  );

  // Refresh clock while typing (fast) or while chat room is open (slow, for stale online detection)
  useEffect(() => {
    if (!activeRoomId) return;
    setClockNow(Date.now());
    const intervalMs = partnerMember?.isTyping ? 2500 : 30000;
    const id = window.setInterval(() => setClockNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [activeRoomId, partnerMember?.isTyping, partnerMember?.typingUpdatedAt, partnerMember?.lastSeenAt]);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      if (typingIdleTimerRef.current !== null) window.clearTimeout(typingIdleTimerRef.current);
      keyboardSyncTimersRef.current.forEach((id) => window.clearTimeout(id));
      keyboardSyncTimersRef.current = [];
    };
  }, []);

  // Reset avatarError whenever header avatar URL changes
  useEffect(() => {
    setAvatarError(false);
  }, [headerAvatarSrc]);

  const scrollToBottomNow = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({top: el.scrollHeight, behavior});
    }
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    let cancelled = false;
    let observerReady = false;
    let redirectResultReady = false;
    const markAuthReady = () => {
      if (!cancelled && observerReady && redirectResultReady) setAuthReady(true);
    };
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (cancelled) return;
      setUser(nextUser);
      if (!nextUser) {
        setActiveRoomId(null);
        setHostRooms([]);
        setHostRoomsLoaded(false);
        setSelectedHostRoomId(null);
        setMembers([]);
        setRawMessages([]);
        setMediaMap({});
        setVisibleCount(INITIAL_VISIBLE_COUNT);
        fetchingMediaIdsRef.current.clear();
        didInitialScrollRef.current = false;
        lastMessageCountRef.current = 0;
      }
      observerReady = true;
      markAuthReady();
    });

    // A redirect returns to this page before the auth observer has necessarily
    // processed the Google result. Resolve it during startup without replacing
    // the observer, which remains the source of truth for session restoration.
    void getRedirectResult(auth, browserPopupRedirectResolver)
      .then((result) => {
        if (cancelled) return;
        if (result?.user) {
          setUser(result.user);
          setAuthError(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String((error as {code?: unknown}).code)
            : '';
        if (code) {
          console.error('Redirect sign-in error:', code, error);
          if (
            code === 'auth/missing-initial-state' ||
            code === 'auth/web-storage-unsupported'
          ) {
            setAuthError(
              'ব্রাউজারে সেশন সংরক্ষণ করা যায়নি। Chrome-এর কুকি/স্টোরেজ চালু রেখে আবার চেষ্টা করুন।'
            );
          } else {
            setAuthError('সাইন ইন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
          }
        }
      })
      .finally(() => {
        redirectResultReady = true;
        markAuthReady();
      });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Remove any legacy ?room= query parameter from the address bar
  useEffect(() => {
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Live throttled typing status updater (zero keystroke spam)
  const setTypingStatus = useCallback(
    (active: boolean) => {
      if (!uid || !activeRoomId) return;
      const now = Date.now();

      if (active) {
        if (isTypingSentRef.current && now - lastTypingSentAtRef.current < TYPING_THROTTLE_MS) {
          return;
        }
        isTypingSentRef.current = true;
        lastTypingSentAtRef.current = now;
      } else {
        if (!isTypingSentRef.current) return;
        isTypingSentRef.current = false;
        lastTypingSentAtRef.current = 0;
      }

      const memberRef = doc(db, 'rooms', activeRoomId, 'members', uid);
      void updateDoc(memberRef, {
        isTyping: active,
        typingUpdatedAt: serverTimestamp(),
      }).catch(() => {
        // Ignore transient typing status failures
      });
    },
    [uid, activeRoomId]
  );

  // Clean up typing flag when leaving room/tab
  useEffect(() => {
    return () => {
      if (isTypingSentRef.current && uid && activeRoomId) {
        isTypingSentRef.current = false;
        void updateDoc(doc(db, 'rooms', activeRoomId, 'members', uid), {
          isTyping: false,
          typingUpdatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    };
  }, [uid, activeRoomId]);

  // Live online presence heartbeat (updates immediately on enter/exit, every 45s while visible)
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) return;
    const memberRef = doc(db, 'rooms', activeRoomId, 'members', uid);

    const writePresence = (online: boolean) => {
      void updateDoc(memberRef, {
        isOnline: online,
        lastSeenAt: serverTimestamp(),
      }).catch(() => {
        // Ignore transient presence errors
      });
    };

    writePresence(true);
    const heartbeatId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        writePresence(true);
      }
    }, ONLINE_HEARTBEAT_MS);

    return () => {
      window.clearInterval(heartbeatId);
      writePresence(false);
    };
  }, [authReady, uid, activeRoomId]);

  const recordKnownMessageId = useCallback((id: string) => {
    const set = notifiedMessageIdsRef.current;
    if (set.has(id)) return;
    set.add(id);
    if (set.size > 400) {
      const first = set.values().next().value;
      if (typeof first === 'string') {
        set.delete(first);
      }
    }
  }, []);

  const triggerMessageNotification = useCallback(
    (msgId: string) => {
      if (!notificationsActiveRef.current) return;
      if (!isOutsideApp()) {
        recordKnownMessageId(msgId);
        return;
      }
      if (notifiedMessageIdsRef.current.has(msgId)) return;
      recordKnownMessageId(msgId);
      void showDiscreetNotification(msgId);
    },
    [recordKnownMessageId]
  );

  // Sync browser notification permission and track active foreground time
  useEffect(() => {
    const syncAppActivity = () => {
      const perm = getNotificationPermission();
      setNotificationPermission(perm);
      if (!isOutsideApp()) {
        lastActiveAtRef.current = Date.now();
      }
    };
    window.addEventListener('focus', syncAppActivity);
    document.addEventListener('visibilitychange', syncAppActivity);
    return () => {
      window.removeEventListener('focus', syncAppActivity);
      document.removeEventListener('visibilitychange', syncAppActivity);
    };
  }, []);

  const handleDraftChange = useCallback(
    (value: string) => {
      setDraft(value);
      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }

      if (value.trim().length > 0 && !editingMessage) {
        setTypingStatus(true);
        typingIdleTimerRef.current = window.setTimeout(() => {
          setTypingStatus(false);
          typingIdleTimerRef.current = null;
        }, TYPING_IDLE_CLEAR_MS);
      } else {
        setTypingStatus(false);
      }
    },
    [editingMessage, setTypingStatus]
  );

  const resetRoomViewState = useCallback(() => {
    setRawMessages([]);
    setMediaMap({});
    setMembers([]);
    setHostAlias(null);
    setMembersLoaded(false);
    prevPartnerTypingRef.current = false;
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    setIsLoadingOlder(false);
    setIsLoadingMessages(false);
    setDraft('');
    setPendingImages([]);
    setActivePreviewIndex(0);
    setLightboxMessage(null);
    setShowEmojiPicker(false);
    setShowMenu(false);
    setShowProfileModal(false);
    setActiveReactionId(null);
    setReplyingTo(null);
    setEditingMessage(null);
    setHighlightedMessageId(null);
    setIsDragging(false);
    setShowScrollBottom(false);
    dragDepthRef.current = 0;
    fetchingMediaIdsRef.current.clear();
    didInitialScrollRef.current = false;
    prevScrollHeightRef.current = null;
    lastMessageCountRef.current = 0;
    nearBottomRef.current = true;
    offlineSaveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    offlineSaveTimersRef.current.clear();
    offlineMediaFetchingRef.current.clear();
    cachedMetaRef.current.clear();
    cachedMetaRoomRef.current = null;
    setCachedMetaReadyRoom(null);
    offlineMembersSavedRef.current = false;
    hasLiveMessagesRef.current = false;
    hasLiveMembersRef.current = false;
    liveMessagesRef.current = [];
    olderMessagesRef.current = [];
    cachedMessagesRef.current = [];
    oldestLiveCursorRef.current = null;
    oldestPagedCursorRef.current = null;
    isFetchingRemoteOlderRef.current = false;
    setHasMoreRemote(false);
  }, []);

  // Immediately lock the app and clear open chat state
  const lockApp = useCallback(() => {
    lastActiveAtRef.current = Date.now();
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    setTypingStatus(false);
    setIsUnlocked(false);
    setShowNewYearGreeting(false);
    setActiveRoomId(null);
    setPendingPin(null);
    setRoomError(null);
    setHostRooms([]);
    setHostRoomsLoaded(false);
    setSelectedHostRoomId(null);
    setShowHostRoomsModal(false);
    setShowThemeModal(false);
    suppressBlurLockRef.current = false;
    resetRoomViewState();
  }, [setTypingStatus, resetRoomViewState]);

  // Auto-lock on app leave/minimize/blur ONLY when PIN lock is enabled
  useEffect(() => {
    if (!pinLockEnabled || (!isUnlocked && !activeRoomId)) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lockApp();
      }
    };

    const handlePageHide = () => {
      lockApp();
    };

    const handleBlur = () => {
      if (!suppressBlurLockRef.current) {
        lockApp();
      }
    };

    const handleFocus = () => {
      suppressBlurLockRef.current = false;
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [pinLockEnabled, isUnlocked, activeRoomId, lockApp]);

  // Reset blur-lock guard if user cancels the native file picker without selecting a file
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return;
    const handleCancel = () => {
      suppressBlurLockRef.current = false;
    };
    input.addEventListener('cancel', handleCancel);
    return () => input.removeEventListener('cancel', handleCancel);
  }, [activeRoomId]);

  // Open or create the guest's fixed 1-to-1 room with host r25427467@gmail.com
  const openGuestFixedRoom = useCallback(async (): Promise<boolean> => {
    if (!authReady || !user || isFixedHostEmail(user.email)) {
      return false;
    }

    setRoomActionLoading(true);
    setRoomError(null);

    const myUid = user.uid;
    const myName = getSafeDisplayName(user.displayName, user.email);
    let derivedRoomId: string | null = null;

    try {
      const roomId = await deriveHostGuestRoomId(myUid);
      derivedRoomId = roomId;
      const roomRef = doc(db, 'rooms', roomId);
      const roomSnap = await getDoc(roomRef);

      if (!roomSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(roomRef, {
          creatorId: myUid,
          hostEmail: FIXED_HOST_EMAIL,
          guestId: myUid,
          guestName: myName,
          memberCount: 1,
          maxMembers: 2,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'rooms', roomId, 'members', myUid), {
          roomId,
          userId: myUid,
          role: 'member',
          displayName: myName,
          joinedAt: serverTimestamp(),
        });
        batch.set(
          doc(db, 'users', myUid),
          {
            ownerId: myUid,
            activeRoomId: roomId,
            displayName: myName,
            updatedAt: serverTimestamp(),
          },
          {merge: true}
        );
        await batch.commit();
      } else {
        const myMemberRef = doc(db, 'rooms', roomId, 'members', myUid);
        const myMemberSnap = await getDoc(myMemberRef);
        if (!myMemberSnap.exists()) {
          setRoomError('চ্যাট খুলতে সমস্যা হয়েছে।');
          return false;
        }
      }

      resetRoomViewState();
      setActiveRoomId(roomId);
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const isOfflineError =
        !navigator.onLine ||
        msg.toLowerCase().includes('offline') ||
        msg.toLowerCase().includes('unavailable') ||
        msg.toLowerCase().includes('network');

      if (isOfflineError && derivedRoomId) {
        const hasCached = await hasCachedRoomData(derivedRoomId);
        if (hasCached) {
          resetRoomViewState();
          setActiveRoomId(derivedRoomId);
          return true;
        }
      }

      if (
        msg.includes('Missing or insufficient permissions') ||
        msg.includes('permission-denied')
      ) {
        setRoomError('অনুমতি পাওয়া যায়নি।');
      } else {
        setRoomError('চ্যাট খোলা যায়নি। আবার চেষ্টা করুন।');
      }
      return false;
    } finally {
      setRoomActionLoading(false);
    }
  }, [authReady, user, resetRoomViewState]);

  // Host (r25427467@gmail.com) atomically joins a guest's fixed room if not joined yet
  const ensureHostJoinedRoom = useCallback(
    async (roomId: string): Promise<void> => {
      if (!authReady || !user || !isFixedHostEmail(user.email)) return;
      if (activeRoomIdRef.current === roomId) return;

      setRoomActionLoading(true);
      setRoomError(null);
      const myUid = user.uid;

      try {
        const roomRef = doc(db, 'rooms', roomId);
        const myMemberRef = doc(db, 'rooms', roomId, 'members', myUid);
        const myMemberSnap = await getDoc(myMemberRef);

        if (!myMemberSnap.exists()) {
          let myName = DEFAULT_ADMIN_NAME;
          let myAvatar: string | undefined;
          try {
            const aliasSnap = await getDoc(doc(db, 'rooms', roomId, 'settings', 'hostAlias'));
            if (aliasSnap.exists()) {
              const aliasData = aliasSnap.data();
              if (typeof aliasData.displayName === 'string' && aliasData.displayName.trim()) {
                myName = aliasData.displayName.trim().slice(0, 80);
              }
              if (
                typeof aliasData.avatarDataUrl === 'string' &&
                aliasData.avatarDataUrl.startsWith('data:image/')
              ) {
                myAvatar = aliasData.avatarDataUrl;
              }
            }
          } catch {
            // Fall back cleanly to default admin name
          }

          const hostMemberPayload: Record<string, unknown> = {
            roomId,
            userId: myUid,
            role: 'owner',
            displayName: myName,
            joinedAt: serverTimestamp(),
          };
          if (myAvatar) {
            hostMemberPayload.avatarDataUrl = myAvatar;
          }

          const batch = writeBatch(db);
          batch.set(myMemberRef, hostMemberPayload);
          batch.update(roomRef, {
            memberCount: increment(1),
            updatedAt: serverTimestamp(),
          });
          batch.set(
            doc(db, 'users', myUid),
            {
              ownerId: myUid,
              activeRoomId: roomId,
              displayName: myName,
              updatedAt: serverTimestamp(),
            },
            {merge: true}
          );
          await batch.commit();
        }

        resetRoomViewState();
        setActiveRoomId(roomId);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        const isOfflineError =
          !navigator.onLine ||
          msg.toLowerCase().includes('offline') ||
          msg.toLowerCase().includes('unavailable') ||
          msg.toLowerCase().includes('network');

        if (isOfflineError) {
          const hasCached = await hasCachedRoomData(roomId);
          if (hasCached) {
            resetRoomViewState();
            setActiveRoomId(roomId);
            return;
          }
        }
        setRoomError('চ্যাট খোলা যায়নি। আবার চেষ্টা করুন।');
      } finally {
        setRoomActionLoading(false);
      }
    },
    [authReady, user, resetRoomViewState]
  );

  // Request notification permission once cleanly inside a user gesture if never asked or disabled
  const maybeEnableNotificationsOnGesture = useCallback(async () => {
    try {
      if (localStorage.getItem('chat_notifications_enabled_v1') === 'false') return;
      if (localStorage.getItem('chat_notifications_asked_v1') === 'true') return;
    } catch {
      // Continue safely
    }
    const perm = getNotificationPermission();
    if (perm === 'granted') {
      setNotificationPermission('granted');
      setNotificationsEnabled(true);
      return;
    }
    if (perm !== 'default') return;

    suppressBlurLockRef.current = true;
    try {
      try {
        localStorage.setItem('chat_notifications_asked_v1', 'true');
      } catch {
        // Ignore storage errors
      }
      const next = await requestNotificationPermission();
      setNotificationPermission(next);
      if (next === 'granted') {
        setNotificationsEnabled(true);
        try {
          localStorage.setItem('chat_notifications_enabled_v1', 'true');
        } catch {
          // Ignore storage errors
        }
      }
    } finally {
      suppressBlurLockRef.current = false;
    }
  }, []);

  // PIN verification: only 0000 opens chat; any other 4-digit PIN shows New Year greeting
  const handleUnlockWithPin = useCallback(
    async (pin: string): Promise<boolean> => {
      const normalizedPin = pin.replace(/\D/g, '');
      if (normalizedPin !== FIXED_ACCESS_PIN) {
        setRoomError(null);
        setPendingPin(null);
        setShowNewYearGreeting(true);
        return true;
      }

      setRoomError(null);
      setIsUnlocked(true);
      void maybeEnableNotificationsOnGesture();

      if (!authReady || !user) {
        setPendingPin(FIXED_ACCESS_PIN);
        return true;
      }

      if (isFixedHostEmail(user.email)) {
        return true;
      }

      return await openGuestFixedRoom();
    },
    [authReady, user, openGuestFixedRoom, maybeEnableNotificationsOnGesture]
  );

  // Clear device notifications whenever the app is unlocked or opened
  useEffect(() => {
    if (isUnlocked && user) {
      void clearAllNotifications();
    }
  }, [isUnlocked, user]);

  // Automatically process PIN 0000 if typed while Firebase Auth was restoring
  useEffect(() => {
    if (!authReady || !user || !pendingPin) return;
    const pinToRun = pendingPin;
    setPendingPin(null);
    if (pinToRun === FIXED_ACCESS_PIN) {
      setIsUnlocked(true);
      if (!isFixedHostEmail(user.email) && !activeRoomId) {
        void openGuestFixedRoom();
      }
    }
  }, [authReady, user, pendingPin, activeRoomId, openGuestFixedRoom]);

  // Direct entry when PIN lock is disabled in the 3-dot menu
  useEffect(() => {
    if (pinLockEnabled) return;
    setIsUnlocked(true);
    if (!authReady || !user || isHost || activeRoomId || roomActionLoading || roomError) {
      return;
    }
    void openGuestFixedRoom();
  }, [
    pinLockEnabled,
    authReady,
    user,
    isHost,
    activeRoomId,
    roomActionLoading,
    roomError,
    openGuestFixedRoom,
  ]);

  // Live rooms listener for host (r25427467@gmail.com) sorted client-side by updatedAt desc
  useEffect(() => {
    if (!authReady || !uid || !isHost || !isUnlocked) {
      setHostRooms([]);
      setHostRoomsLoaded(false);
      return;
    }

    const roomsQuery = query(
      collection(db, 'rooms'),
      where('hostEmail', '==', FIXED_HOST_EMAIL),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      roomsQuery,
      (snapshot) => {
        const list: HostRoomSummary[] = snapshot.docs
          .map((docSnap) => {
            const data = docSnap.data();
            return {
              roomId: docSnap.id,
              guestId: String(data.guestId || ''),
              guestName:
                typeof data.guestName === 'string' && data.guestName.trim().length > 0
                  ? data.guestName.trim()
                  : 'ব্যবহারকারী',
              updatedAt: extractMillis(data.updatedAt) || extractMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.updatedAt - a.updatedAt);

        setHostRooms(list);
        setHostRoomsLoaded(true);

        // Notify host if another room updated while outside the app or viewing a different chat
        const selfWriteRecently = Date.now() - lastSelfWriteAtRef.current < 3500;
        if (!selfWriteRecently) {
          for (const room of list) {
            const prevUpdated = hostRoomUpdatedAtMapRef.current.get(room.roomId);
            hostRoomUpdatedAtMapRef.current.set(room.roomId, room.updatedAt);
            if (
              prevUpdated !== undefined &&
              room.updatedAt > prevUpdated &&
              room.roomId !== activeRoomIdRef.current &&
              isOutsideApp()
            ) {
              triggerMessageNotification(`room-${room.roomId}-${room.updatedAt}`);
            }
          }
        }

        const targetRoomId =
          selectedHostRoomId && list.some((r) => r.roomId === selectedHostRoomId)
            ? selectedHostRoomId
            : list[0]?.roomId ?? null;

        if (targetRoomId && activeRoomIdRef.current !== targetRoomId) {
          void ensureHostJoinedRoom(targetRoomId);
        } else if (!targetRoomId && activeRoomIdRef.current !== null) {
          setActiveRoomId(null);
        }
      },
      (error) => {
        setHostRoomsLoaded(true);
        if (!navigator.onLine) return;
        try {
          handleFirestoreError(error, OperationType.LIST, 'rooms');
        } catch (wrapped) {
          console.error(wrapped);
        }
      }
    );

    return unsubscribe;
  }, [
    authReady,
    uid,
    isHost,
    isUnlocked,
    selectedHostRoomId,
    ensureHostJoinedRoom,
    triggerMessageNotification,
  ]);

  // Live room membership listener (handles synced profiles + live typing status)
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) {
      setMembers([]);
      setMembersLoaded(false);
      return;
    }

    setMembersLoaded(false);
    const membersPath = `rooms/${activeRoomId}/members`;
    const q = query(
      collection(db, membersPath),
      where('roomId', '==', activeRoomId),
      limit(10)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: RoomMemberInfo[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            userId: String(data.userId || docSnap.id),
            role: data.role === 'member' ? 'member' : 'owner',
            displayName: typeof data.displayName === 'string' ? data.displayName : 'ব্যবহারকারী',
            avatarDataUrl:
              typeof data.avatarDataUrl === 'string' ? data.avatarDataUrl : undefined,
            isTyping: Boolean(data.isTyping),
            typingUpdatedAt: extractMillis(data.typingUpdatedAt),
            isOnline: Boolean(data.isOnline),
            lastSeenAt: extractMillis(data.lastSeenAt),
          };
        });
        hasLiveMembersRef.current = true;
        setMembers(list);
        setMembersLoaded(true);
        setClockNow(Date.now());
      },
      (error) => {
        if (!navigator.onLine) return;
        try {
          handleFirestoreError(error, OperationType.LIST, membersPath);
        } catch (wrapped) {
          console.error(wrapped);
        }
      }
    );

    return unsubscribe;
  }, [authReady, uid, activeRoomId]);

  // Track room update timestamps while host is active so locked background detection is accurate
  useEffect(() => {
    if (!isHost) return;
    for (const room of hostRooms) {
      hostRoomUpdatedAtMapRef.current.set(room.roomId, room.updatedAt);
    }
  }, [isHost, hostRooms]);

  // Ensure notifyRoomId stays ready even on lock screen / reload so notifications fire outside the app
  useEffect(() => {
    if (!authReady || !uid) {
      setNotifyRoomId(null);
      return;
    }

    if (activeRoomId) {
      setNotifyRoomId(activeRoomId);
      try {
        localStorage.setItem(`${LAST_NOTIFY_ROOM_PREFIX}${uid}`, activeRoomId);
      } catch {
        // Ignore storage errors
      }
      return;
    }

    if (!isHost) {
      void deriveHostGuestRoomId(uid).then((roomId) => {
        setNotifyRoomId((prev) => prev || roomId);
      });
      return;
    }

    try {
      const saved = localStorage.getItem(`${LAST_NOTIFY_ROOM_PREFIX}${uid}`);
      if (saved) {
        setNotifyRoomId((prev) => prev || saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, [authReady, uid, isHost, activeRoomId]);

  // Background message notification listener when locked (!activeRoomId)
  useEffect(() => {
    if (!authReady || !uid || activeRoomId || !notifyRoomId) return;
    if (!notificationsActive) return;

    const messagesPath = `rooms/${notifyRoomId}/messages`;
    const bgQuery = query(
      collection(db, messagesPath),
      orderBy('createdAt', 'desc'),
      limit(BG_NOTIFY_LIMIT)
    );

    let isInitial = true;
    const seenIds = new Set<string>();

    const unsubscribe = onSnapshot(
      bgQuery,
      (snapshot) => {
        if (isInitial) {
          isInitial = false;
          snapshot.docs.forEach((d) => {
            seenIds.add(d.id);
            const data = d.data();
            const senderId = String(data.senderId || '');
            const createdMs = extractMillis(data.createdAt);
            // Catch messages that arrived during lock-handoff right after leaving app
            if (
              senderId &&
              senderId !== uid &&
              createdMs > lastActiveAtRef.current - 6000 &&
              isOutsideApp()
            ) {
              triggerMessageNotification(d.id);
            } else {
              recordKnownMessageId(d.id);
            }
          });
          return;
        }
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added' && !seenIds.has(change.doc.id)) {
            seenIds.add(change.doc.id);
            const senderId = String(change.doc.data().senderId || '');
            if (senderId && senderId !== uid) {
              triggerMessageNotification(change.doc.id);
            } else {
              recordKnownMessageId(change.doc.id);
            }
          }
        });
      },
      () => {
        // Ignore transient background notification listener errors
      }
    );

    return unsubscribe;
  }, [
    authReady,
    uid,
    activeRoomId,
    notifyRoomId,
    notificationsActive,
    triggerMessageNotification,
    recordKnownMessageId,
  ]);

  // Host background listener across all guest rooms when locked (!activeRoomId)
  useEffect(() => {
    if (!authReady || !uid || !isHost || activeRoomId) return;
    if (!notificationsActive) return;

    const roomsQuery = query(
      collection(db, 'rooms'),
      where('hostEmail', '==', FIXED_HOST_EMAIL),
      limit(50)
    );

    let isInitial = true;

    const unsubscribe = onSnapshot(
      roomsQuery,
      (snapshot) => {
        const selfWriteRecently = Date.now() - lastSelfWriteAtRef.current < 3500;

        if (isInitial) {
          isInitial = false;
          snapshot.docs.forEach((d) => {
            const data = d.data();
            const updatedMs = extractMillis(data.updatedAt) || extractMillis(data.createdAt);
            const prevMs = hostRoomUpdatedAtMapRef.current.get(d.id);
            hostRoomUpdatedAtMapRef.current.set(d.id, updatedMs);
            if (
              prevMs !== undefined &&
              updatedMs > prevMs &&
              d.id !== notifyRoomId &&
              !selfWriteRecently
            ) {
              triggerMessageNotification(`room-${d.id}-${updatedMs}`);
            }
          });
          return;
        }

        snapshot.docChanges().forEach((change) => {
          if (change.type !== 'added' && change.type !== 'modified') return;
          const data = change.doc.data();
          const updatedMs = extractMillis(data.updatedAt) || extractMillis(data.createdAt);
          const prevMs = hostRoomUpdatedAtMapRef.current.get(change.doc.id) ?? 0;
          hostRoomUpdatedAtMapRef.current.set(change.doc.id, updatedMs);

          const isNewActivity =
            change.type === 'added' ? prevMs === 0 : updatedMs > prevMs;

          // Avoid duplicate alert for notifyRoomId (already tracked by bgQuery above)
          if (
            isNewActivity &&
            change.doc.id !== notifyRoomId &&
            !selfWriteRecently
          ) {
            triggerMessageNotification(`room-${change.doc.id}-${updatedMs || Date.now()}`);
          }
        });
      },
      () => {
        // Ignore transient host background notification errors
      }
    );

    return unsubscribe;
  }, [
    authReady,
    uid,
    isHost,
    activeRoomId,
    notifyRoomId,
    notificationsActive,
    triggerMessageNotification,
  ]);

  // Live room theme listener (syncs uploaded photo & zoom scale between guest and admin)
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) return;

    try {
      const cachedRaw = localStorage.getItem(`${ROOM_THEME_CACHE_PREFIX}${activeRoomId}`);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as {wallpaper?: unknown; scale?: unknown};
        if (typeof parsed.wallpaper === 'string') {
          setThemeWallpaper(parsed.wallpaper);
        }
        if (typeof parsed.scale === 'number' && Number.isFinite(parsed.scale)) {
          setThemeScale(Math.max(40, Math.min(240, Math.round(parsed.scale))));
        }
      } else {
        setThemeWallpaper('');
        setThemeScale(100);
      }
    } catch {
      // Ignore cache parse errors
    }

    const themePath = `rooms/${activeRoomId}/settings/theme`;
    const unsubscribe = onSnapshot(
      doc(db, themePath),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const nextWallpaper = typeof data.wallpaper === 'string' ? data.wallpaper : '';
        const rawScale = Number(data.scale ?? 100);
        const nextScale = Number.isFinite(rawScale)
          ? Math.max(40, Math.min(240, Math.round(rawScale)))
          : 100;

        setThemeWallpaper(nextWallpaper);
        setThemeScale(nextScale);

        try {
          localStorage.setItem(
            `${ROOM_THEME_CACHE_PREFIX}${activeRoomId}`,
            JSON.stringify({wallpaper: nextWallpaper, scale: nextScale})
          );
          if (nextWallpaper) {
            localStorage.setItem(THEME_WALLPAPER_STORAGE_KEY, nextWallpaper);
          } else {
            localStorage.removeItem(THEME_WALLPAPER_STORAGE_KEY);
          }
          localStorage.setItem(THEME_SCALE_STORAGE_KEY, String(nextScale));
        } catch {
          // Ignore localStorage quota issues
        }
      },
      (error) => {
        if (!navigator.onLine) return;
        try {
          handleFirestoreError(error, OperationType.GET, themePath);
        } catch (wrapped) {
          console.error(wrapped);
        }
      }
    );

    return unsubscribe;
  }, [authReady, uid, activeRoomId]);

  // Live host alias listener (allows guest & host to customize admin display name/photo anytime)
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) return;
    const aliasPath = `rooms/${activeRoomId}/settings/hostAlias`;
    const unsubscribe = onSnapshot(
      doc(db, aliasPath),
      (snap) => {
        if (!snap.exists()) {
          setHostAlias(null);
          return;
        }
        const data = snap.data();
        const displayName =
          typeof data.displayName === 'string' && data.displayName.trim()
            ? data.displayName.trim().slice(0, 80)
            : DEFAULT_ADMIN_NAME;
        const avatarDataUrl =
          typeof data.avatarDataUrl === 'string' && data.avatarDataUrl.startsWith('data:image/')
            ? data.avatarDataUrl
            : undefined;
        setHostAlias({displayName, avatarDataUrl});
      },
      () => {
        // Ignore transient alias listener errors
      }
    );
    return unsubscribe;
  }, [authReady, uid, activeRoomId]);

  // Live room messages listener (always tracks the newest messages in descending order)
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) {
      setIsLoadingMessages(false);
      return;
    }

    setIsLoadingMessages(true);
    const messagesPath = `rooms/${activeRoomId}/messages`;
    const messagesQuery = query(
      collection(db, messagesPath),
      orderBy('createdAt', 'desc'),
      limit(LIVE_MESSAGES_LIMIT)
    );

    const seenMessageIds = new Set<string>();
    let isInitialSnapshot = true;

    const unsubscribe = onSnapshot(
      messagesQuery,
      (snapshot) => {
        const docs: ChatMessage[] = snapshot.docs.map((docSnap) =>
          mapDocToChatMessage(docSnap, activeRoomId, uid)
        );

        // Notify outside the app OR play incoming receive sound inside the app
        if (isInitialSnapshot) {
          isInitialSnapshot = false;
          snapshot.docs.forEach((d) => {
            seenMessageIds.add(d.id);
            recordKnownMessageId(d.id);
          });
        } else {
          const outside = isOutsideApp();
          let playedReceiveInBatch = false;
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added' && !seenMessageIds.has(change.doc.id)) {
              seenMessageIds.add(change.doc.id);
              const senderId = String(change.doc.data().senderId || '');
              if (senderId && senderId !== uid) {
                if (outside) {
                  triggerMessageNotification(change.doc.id);
                } else {
                  if (!playedReceiveInBatch) {
                    playedReceiveInBatch = true;
                    playReceiveSound();
                  }
                  recordKnownMessageId(change.doc.id);
                }
              } else {
                recordKnownMessageId(change.doc.id);
              }
            }
          });
        }

        // Only advance the initial cursor before user has paged further back
        if (snapshot.docs.length > 0 && !oldestPagedCursorRef.current) {
          oldestLiveCursorRef.current = snapshot.docs[snapshot.docs.length - 1];
          setHasMoreRemote(snapshot.docs.length === LIVE_MESSAGES_LIMIT);
        } else if (snapshot.docs.length === 0 && !oldestPagedCursorRef.current) {
          oldestLiveCursorRef.current = null;
          setHasMoreRemote(false);
        }

        hasLiveMessagesRef.current = true;
        liveMessagesRef.current = docs;
        recomputeMergedMessages();
        setIsLoadingMessages(false);
      },
      (error) => {
        setIsLoadingMessages(false);
        const msg = error instanceof Error ? error.message : String(error);
        if (
          !navigator.onLine ||
          msg.toLowerCase().includes('offline') ||
          msg.toLowerCase().includes('unavailable')
        ) {
          return;
        }
        try {
          handleFirestoreError(error, OperationType.LIST, messagesPath);
        } catch (wrapped) {
          setFirestoreFatalError(
            wrapped instanceof Error ? wrapped : new Error(String(wrapped))
          );
        }
      }
    );

    return unsubscribe;
  }, [
    authReady,
    uid,
    activeRoomId,
    recomputeMergedMessages,
    triggerMessageNotification,
    recordKnownMessageId,
  ]);

  // Hydrate previously saved room data from mobile IndexedDB and merge with live/paged history
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) {
      cachedMetaRef.current.clear();
      cachedMetaRoomRef.current = null;
      setCachedMetaReadyRoom(null);
      return;
    }

    let cancelled = false;
    offlineMembersSavedRef.current = false;

    void Promise.all([
      loadCachedRoomMessages(activeRoomId, uid),
      loadCachedRoomMembers(activeRoomId),
      getCachedMessageMeta(activeRoomId),
    ]).then(([cachedMsgs, cachedMembers, meta]) => {
      if (cancelled) return;
      cachedMetaRef.current = meta;
      cachedMetaRoomRef.current = activeRoomId;
      setCachedMetaReadyRoom(activeRoomId);

      if (!hasLiveMembersRef.current && cachedMembers.length > 0) {
        setMembers(cachedMembers);
        setMembersLoaded(true);
      }
      if (cachedMsgs.messages.length > 0) {
        cachedMessagesRef.current = cachedMsgs.messages;
        recomputeMergedMessages();
        setIsLoadingMessages(false);
      }
      if (Object.keys(cachedMsgs.media).length > 0) {
        setMediaMap((prev) => ({...cachedMsgs.media, ...prev}));
      }
    });

    return () => {
      cancelled = true;
      offlineSaveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      offlineSaveTimersRef.current.clear();
      offlineMediaFetchingRef.current.clear();
    };
  }, [authReady, uid, activeRoomId, recomputeMergedMessages]);

  // Download each message (and its image) to mobile storage 3 minutes after it is sent
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) return;
    if (cachedMetaReadyRoom !== activeRoomId || cachedMetaRoomRef.current !== activeRoomId) return;
    if (rawMessages.length === 0) return;

    const persistMessage = async (roomId: string, msgId: string) => {
      const latestMsg = rawMessagesRef.current.find((m) => m.id === msgId);
      if (!latestMsg) return;

      let imageData = mediaMapRef.current[msgId];
      const existingMeta = cachedMetaRef.current.get(msgId);

      if (
        latestMsg.hasImage &&
        !imageData &&
        !existingMeta?.hasImageData &&
        navigator.onLine &&
        !offlineMediaFetchingRef.current.has(msgId)
      ) {
        offlineMediaFetchingRef.current.add(msgId);
        try {
          const snap = await getDoc(doc(db, `rooms/${roomId}/messageMedia/${msgId}`));
          if (snap.exists()) {
            const data = snap.data();
            if (typeof data.dataUrl === 'string' && data.dataUrl.length > 0) {
              imageData = data.dataUrl;
            }
          }
        } catch {
          // Will retry gently on a later visit
        } finally {
          offlineMediaFetchingRef.current.delete(msgId);
        }
      }

      const savedMeta = await saveCachedMessage(roomId, latestMsg, imageData);
      if (savedMeta && cachedMetaRoomRef.current === roomId) {
        cachedMetaRef.current.set(msgId, savedMeta);
      }

      if (!offlineMembersSavedRef.current && membersRef.current.length > 0) {
        offlineMembersSavedRef.current = true;
        void saveCachedRoomMembers(roomId, membersRef.current);
      }
    };

    const now = Date.now();
    let staleIndex = 0;

    for (const msg of rawMessages) {
      const existing = cachedMetaRef.current.get(msg.id);
      const signature = computeMessageSignature(msg);
      const needsImageFill = Boolean(msg.hasImage && !existing?.hasImageData && mediaMap[msg.id]);

      if (existing) {
        if (existing.signature !== signature || needsImageFill) {
          void persistMessage(activeRoomId, msg.id);
        }
        continue;
      }

      if (offlineSaveTimersRef.current.has(msg.id)) {
        continue;
      }

      const elapsed = now - msg.timestamp;
      const delayMs =
        elapsed >= MESSAGE_OFFLINE_DELAY_MS
          ? 250 * staleIndex++
          : MESSAGE_OFFLINE_DELAY_MS - elapsed;

      const timerId = window.setTimeout(() => {
        offlineSaveTimersRef.current.delete(msg.id);
        if (cachedMetaRoomRef.current !== activeRoomId) return;
        void persistMessage(activeRoomId, msg.id);
      }, delayMs);

      offlineSaveTimersRef.current.set(msg.id, timerId);
    }
  }, [authReady, uid, activeRoomId, cachedMetaReadyRoom, rawMessages, mediaMap]);

  // Slice ONLY the bottom visible window so boot is instant & older messages load on scroll-up
  const hiddenOlderCount = Math.max(0, rawMessages.length - visibleCount);
  const visibleRawMessages = useMemo(
    () =>
      hiddenOlderCount > 0
        ? rawMessages.slice(rawMessages.length - visibleCount)
        : rawMessages,
    [rawMessages, visibleCount, hiddenOlderCount]
  );

  // Lazy-fetch image payloads ONLY for messages inside the currently visible window
  useEffect(() => {
    if (!authReady || !uid || !activeRoomId) return;

    const missingIds = visibleRawMessages
      .filter(
        (msg) =>
          msg.hasImage &&
          !mediaMap[msg.id] &&
          !fetchingMediaIdsRef.current.has(msg.id)
      )
      .map((msg) => msg.id);

    if (missingIds.length === 0) return;

    let cancelled = false;
    missingIds.forEach((id) => fetchingMediaIdsRef.current.add(id));

    for (const messageId of missingIds) {
      const mediaPath = `rooms/${activeRoomId}/messageMedia/${messageId}`;
      getDoc(doc(db, mediaPath))
        .then((snap) => {
          if (cancelled || !snap.exists()) return;
          const data = snap.data();
          if (typeof data.dataUrl === 'string' && data.dataUrl.length > 0) {
            setMediaMap((prev) =>
              prev[messageId] ? prev : {...prev, [messageId]: data.dataUrl}
            );
          }
        })
        .catch((error) => {
          fetchingMediaIdsRef.current.delete(messageId);
          if (cancelled) return;
          try {
            handleFirestoreError(error, OperationType.GET, mediaPath);
          } catch (wrapped) {
            console.error(wrapped);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, activeRoomId, visibleRawMessages, mediaMap]);

  const visibleMessages = useMemo<ChatMessage[]>(
    () =>
      visibleRawMessages.map((msg) =>
        msg.hasImage && mediaMap[msg.id] ? {...msg, image: mediaMap[msg.id]} : msg
      ),
    [visibleRawMessages, mediaMap]
  );

  const allMessagesWithMedia = useMemo<ChatMessage[]>(
    () =>
      rawMessages.map((msg) =>
        msg.hasImage && mediaMap[msg.id] ? {...msg, image: mediaMap[msg.id]} : msg
      ),
    [rawMessages, mediaMap]
  );

  // Preserve exact scroll position after prepending older messages
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    if (prevScrollHeightRef.current !== null) {
      const addedHeight = el.scrollHeight - prevScrollHeightRef.current;
      if (addedHeight > 0) {
        el.scrollTop = addedHeight;
      }
      prevScrollHeightRef.current = null;
      setIsLoadingOlder(false);
      return;
    }

    if (!isLoadingMessages && rawMessages.length > 0 && !didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      el.scrollTop = el.scrollHeight;
      lastMessageCountRef.current = rawMessages.length;
      return;
    }

    // Auto-scroll when a new message arrives and user is near the bottom
    if (rawMessages.length > lastMessageCountRef.current) {
      const newest = rawMessages[rawMessages.length - 1];
      if (nearBottomRef.current || newest?.isMine) {
        window.requestAnimationFrame(() => scrollToBottomNow('smooth'));
      }
    }
    lastMessageCountRef.current = rawMessages.length;
  }, [visibleMessages, rawMessages, isLoadingMessages, scrollToBottomNow]);

  // Keep typing bubble visible inside scroll container without ever shifting the outer viewport
  useEffect(() => {
    if (isPartnerTyping && nearBottomRef.current) {
      window.requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (el) {
          el.scrollTo({top: el.scrollHeight, behavior: 'smooth'});
        }
      });
    }
  }, [isPartnerTyping]);

  // Keep chat scrolled up with the composer when mobile keyboard opens or visualViewport shrinks
  useEffect(() => {
    if (!activeRoomId) return;
    const rootStyle = document.documentElement.style;

    const snapBottomIfNear = () => {
      const el = scrollContainerRef.current;
      if (!el || !nearBottomRef.current) return;
      el.scrollTop = el.scrollHeight;
      window.requestAnimationFrame(() => {
        if (scrollContainerRef.current && nearBottomRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    };

    const syncVisualViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        rootStyle.setProperty('--app-vv-height', `${Math.round(vv.height)}px`);
        rootStyle.setProperty('--app-vv-top', `${Math.round(vv.offsetTop)}px`);
      } else {
        rootStyle.removeProperty('--app-vv-height');
        rootStyle.removeProperty('--app-vv-top');
      }
      snapBottomIfNear();
    };

    syncVisualViewport();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncVisualViewport);
      vv.addEventListener('scroll', syncVisualViewport);
    }
    window.addEventListener('resize', syncVisualViewport);

    const containerEl = scrollContainerRef.current;
    if (containerEl) {
      prevClientHeightRef.current = containerEl.clientHeight;
    }

    let resizeObserver: ResizeObserver | null = null;
    if (containerEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        const prevH = prevClientHeightRef.current;
        const nextH = containerEl.clientHeight;
        prevClientHeightRef.current = nextH;
        if (prevH !== null && nextH < prevH && nearBottomRef.current) {
          containerEl.scrollTop = containerEl.scrollHeight;
          window.requestAnimationFrame(() => {
            if (nearBottomRef.current) {
              containerEl.scrollTop = containerEl.scrollHeight;
            }
          });
        }
      });
      resizeObserver.observe(containerEl);
    }

    return () => {
      if (vv) {
        vv.removeEventListener('resize', syncVisualViewport);
        vv.removeEventListener('scroll', syncVisualViewport);
      }
      window.removeEventListener('resize', syncVisualViewport);
      resizeObserver?.disconnect();
      rootStyle.removeProperty('--app-vv-height');
      rootStyle.removeProperty('--app-vv-top');
    };
  }, [activeRoomId]);

  const loadOlderMessages = useCallback(async () => {
    if (isLoadingOlder || isFetchingRemoteOlderRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;

    if (hiddenOlderCount > 0) {
      setIsLoadingOlder(true);
      prevScrollHeightRef.current = el.scrollHeight;
      setVisibleCount((prev) => Math.min(rawMessages.length, prev + LOAD_MORE_STEP));
      return;
    }

    if (!activeRoomId || !uid || !hasMoreRemote || !navigator.onLine) return;
    const cursor = oldestPagedCursorRef.current ?? oldestLiveCursorRef.current;
    if (!cursor) {
      setHasMoreRemote(false);
      return;
    }

    isFetchingRemoteOlderRef.current = true;
    setIsLoadingOlder(true);
    prevScrollHeightRef.current = el.scrollHeight;

    const messagesPath = `rooms/${activeRoomId}/messages`;
    try {
      const olderQuery = query(
        collection(db, messagesPath),
        orderBy('createdAt', 'desc'),
        startAfter(cursor),
        limit(OLDER_PAGE_SIZE)
      );
      const snap = await getDocs(olderQuery);
      if (activeRoomIdRef.current !== activeRoomId) return;

      if (snap.docs.length === 0) {
        setHasMoreRemote(false);
        prevScrollHeightRef.current = null;
        setIsLoadingOlder(false);
        return;
      }

      const fetched = snap.docs.map((docSnap) =>
        mapDocToChatMessage(docSnap, activeRoomId, uid)
      );
      oldestPagedCursorRef.current = snap.docs[snap.docs.length - 1];
      setHasMoreRemote(snap.docs.length === OLDER_PAGE_SIZE);

      const olderById = new Map(olderMessagesRef.current.map((m) => [m.id, m]));
      for (const msg of fetched) {
        olderById.set(msg.id, msg);
      }
      olderMessagesRef.current = Array.from(olderById.values());
      const merged = recomputeMergedMessages();
      setVisibleCount((prev) => Math.min(merged.length, prev + fetched.length));
    } catch (error) {
      prevScrollHeightRef.current = null;
      setIsLoadingOlder(false);
      if (navigator.onLine) {
        try {
          handleFirestoreError(error, OperationType.LIST, messagesPath);
        } catch (wrapped) {
          console.error(wrapped);
        }
      }
    } finally {
      isFetchingRemoteOlderRef.current = false;
    }
  }, [
    activeRoomId,
    uid,
    hiddenOlderCount,
    isLoadingOlder,
    hasMoreRemote,
    rawMessages.length,
    recomputeMergedMessages,
  ]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const prevH = prevClientHeightRef.current;
    const nextH = el.clientHeight;
    if (prevH !== null && nextH < prevH && nearBottomRef.current) {
      prevClientHeightRef.current = nextH;
      el.scrollTop = el.scrollHeight;
      setShowScrollBottom(false);
      return;
    }
    prevClientHeightRef.current = nextH;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 140;
    nearBottomRef.current = isNearBottom;
    setShowScrollBottom(distanceFromBottom > 180);

    // Load older messages smoothly when scrolled near top (both local window and remote pages)
    if (
      el.scrollTop <= 90 &&
      (hiddenOlderCount > 0 || (hasMoreRemote && navigator.onLine)) &&
      !isLoadingOlder
    ) {
      void loadOlderMessages();
    }
  }, [hiddenOlderCount, hasMoreRemote, isLoadingOlder, loadOlderMessages]);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (showMenu && menuRef.current && !menuRef.current.contains(target)) {
        setShowMenu(false);
      }
      if (showEmojiPicker && emojiRef.current && !emojiRef.current.contains(target)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showMenu, showEmojiPicker]);

  // Close modals on Escape
  useEffect(() => {
    if (!showProfileModal && !showThemeModal && !showHostRoomsModal) return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowProfileModal(false);
        setShowThemeModal(false);
        setShowHostRoomsModal(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showProfileModal, showThemeModal, showHostRoomsModal]);

  // Prevent browser copy, cut, selection, and native context menu on displayed text
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const preventIfNotEditable = (e: Event) => {
      if (!isEditable(e.target)) {
        e.preventDefault();
      }
    };

    const handleKeyDownBlockCopy = (e: globalThis.KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'c' || key === 'x' || key === 'a')) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', preventIfNotEditable);
    document.addEventListener('selectstart', preventIfNotEditable);
    document.addEventListener('copy', preventIfNotEditable);
    document.addEventListener('cut', preventIfNotEditable);
    document.addEventListener('dragstart', preventIfNotEditable);
    document.addEventListener('keydown', handleKeyDownBlockCopy);

    return () => {
      document.removeEventListener('contextmenu', preventIfNotEditable);
      document.removeEventListener('selectstart', preventIfNotEditable);
      document.removeEventListener('copy', preventIfNotEditable);
      document.removeEventListener('cut', preventIfNotEditable);
      document.removeEventListener('dragstart', preventIfNotEditable);
      document.removeEventListener('keydown', handleKeyDownBlockCopy);
    };
  }, []);

  // Silently capture links/text shared via OS share sheet (never shown before PIN unlock)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedTitle = (params.get('shared_title') || '').trim();
      const sharedText = (params.get('shared_text') || '').trim();
      const sharedUrl = (params.get('shared_url') || '').trim();
      if (!sharedTitle && !sharedText && !sharedUrl) return;

      const parts: string[] = [];
      if (sharedTitle && !sharedText.includes(sharedTitle)) {
        parts.push(sharedTitle);
      }
      if (sharedText) {
        parts.push(sharedText);
      }
      if (sharedUrl && !parts.some((p) => p.includes(sharedUrl))) {
        parts.push(sharedUrl);
      }
      const combined = parts.join('\n').trim().slice(0, MAX_TEXT_LENGTH);
      if (combined) {
        pendingSharedRef.current = combined;
      }
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // Ignore malformed share query params
    }
  }, []);

  // Populate composer with any pending shared link/text once chat opens
  useEffect(() => {
    if (!activeRoomId || !pendingSharedRef.current) return;
    const incoming = pendingSharedRef.current;
    pendingSharedRef.current = null;
    setDraft((prev) => (prev.trim() ? `${prev}\n${incoming}` : incoming).slice(0, MAX_TEXT_LENGTH));
  }, [activeRoomId]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const handleSignIn = useCallback(async () => {
    suppressBlurLockRef.current = true;
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      if (result?.user) {
        setUser(result.user);
      }
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as {code?: unknown}).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
          return;
        } catch (redirectError) {
          console.error('Redirect sign-in launch error:', redirectError);
          setAuthError('সাইন ইন পেজ খোলা যায়নি। আবার চেষ্টা করুন।');
          return;
        }
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Popup sign-in error:', code, error);
        setAuthError('সাইন ইন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
      }
    } finally {
      suppressBlurLockRef.current = false;
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setNotifyRoomId(null);
    if (uid && activeRoomId) {
      await updateDoc(doc(db, 'rooms', activeRoomId, 'members', uid), {
        isOnline: false,
        lastSeenAt: serverTimestamp(),
      }).catch(() => {});
    }
    lockApp();
    await signOut(auth);
  }, [uid, activeRoomId, lockApp]);

  const saveNotificationPref = useCallback((enabled: boolean) => {
    setNotificationsEnabled(enabled);
    try {
      localStorage.setItem('chat_notifications_enabled_v1', enabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleNotificationToggle = useCallback(async () => {
    setShowMenu(false);

    if (notificationsActive) {
      saveNotificationPref(false);
      showNotice('নোটিফিকেশন বন্ধ করা হয়েছে।');
      return;
    }

    const current = getNotificationPermission();
    setNotificationPermission(current);

    if (current === 'unsupported') {
      showNotice('এই ব্রাউজারে নোটিফিকেশন সমর্থিত নয়।');
      return;
    }

    if (current === 'granted') {
      saveNotificationPref(true);
      await showDiscreetNotification();
      showNotice('নোটিফিকেশন চালু হয়েছে।');
      return;
    }

    if (current === 'denied') {
      saveNotificationPref(false);
      showNotice('ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দিন।');
      return;
    }

    suppressBlurLockRef.current = true;
    try {
      const next = await requestNotificationPermission();
      setNotificationPermission(next);
      if (next === 'granted') {
        saveNotificationPref(true);
        await showDiscreetNotification();
        showNotice('নোটিফিকেশন চালু হয়েছে।');
      } else {
        saveNotificationPref(false);
        showNotice('নোটিফিকেশন অনুমতি দেওয়া হয়নি।');
      }
    } finally {
      suppressBlurLockRef.current = false;
    }
  }, [notificationsActive, saveNotificationPref, showNotice]);

  const handleTogglePinLock = useCallback(() => {
    setShowMenu(false);
    setPinLockEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PIN_LOCK_STORAGE_KEY, next ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
      showNotice(
        next
          ? 'পাসওয়ার্ড লক চালু করা হয়েছে (পাসওয়ার্ড: 0000)।'
          : 'পাসওয়ার্ড লক বন্ধ করা হয়েছে। এখন সরাসরি চ্যাট খুলবে।'
      );
      return next;
    });
  }, [showNotice]);

  const handleToggleDarkMode = useCallback(() => {
    setShowMenu(false);
    setDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DARK_MODE_STORAGE_KEY, next ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
      showNotice(next ? 'ডার্ক মোড চালু করা হয়েছে।' : 'ডার্ক মোড বন্ধ করা হয়েছে।');
      return next;
    });
  }, [showNotice]);

  const handleApplyTheme = useCallback(
    async (wallpaper: string, scale: number) => {
      const clampedScale = Math.max(40, Math.min(240, Math.round(scale)));
      setThemeWallpaper(wallpaper);
      setThemeScale(clampedScale);
      setShowThemeModal(false);

      try {
        if (activeRoomId) {
          localStorage.setItem(
            `${ROOM_THEME_CACHE_PREFIX}${activeRoomId}`,
            JSON.stringify({wallpaper, scale: clampedScale})
          );
        }
        if (wallpaper) {
          localStorage.setItem(THEME_WALLPAPER_STORAGE_KEY, wallpaper);
        } else {
          localStorage.removeItem(THEME_WALLPAPER_STORAGE_KEY);
        }
        localStorage.setItem(THEME_SCALE_STORAGE_KEY, String(clampedScale));
      } catch {
        // Ignore localStorage quota limits if photo is cached in Firestore
      }

      if (uid && activeRoomId) {
        const themePath = `rooms/${activeRoomId}/settings/theme`;
        try {
          await setDoc(doc(db, themePath), {
            roomId: activeRoomId,
            settingId: 'theme',
            updatedBy: uid,
            wallpaper,
            scale: clampedScale,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          showNotice('থিম অনলাইনে সংরক্ষণ করা যায়নি।');
          try {
            handleFirestoreError(error, OperationType.WRITE, themePath);
          } catch (wrapped) {
            if (
              wrapped instanceof Error &&
              wrapped.message.includes('Missing or insufficient permissions')
            ) {
              setFirestoreFatalError(wrapped);
            }
          }
          return;
        }
      }

      showNotice(wallpaper ? 'থিম সবার জন্য পরিবর্তন করা হয়েছে।' : 'ডিফল্ট থিম ফিরিয়ে আনা হয়েছে।');
    },
    [uid, activeRoomId, showNotice]
  );

  const handleSaveProfile = useCallback(
    async (target: 'me' | 'partner', newName: string, newAvatar?: string) => {
      if (!uid || !activeRoomId) return;
      const cleanName = newName.trim().slice(0, 80);
      if (!cleanName) return;

      setIsSavingProfile(true);
      const validAvatar =
        typeof newAvatar === 'string' && newAvatar.startsWith('data:image/')
          ? newAvatar
          : undefined;
      const targetPath =
        target === 'me'
          ? `rooms/${activeRoomId}/members/${uid}`
          : partnerMember
            ? `rooms/${activeRoomId}/members/${partnerMember.userId}`
            : `rooms/${activeRoomId}/settings/hostAlias`;

      try {
        const batch = writeBatch(db);

        if (target === 'me') {
          const memberUpdates: Record<string, unknown> = {
            displayName: cleanName,
            updatedAt: serverTimestamp(),
          };
          if (validAvatar && validAvatar !== currentMember?.avatarDataUrl) {
            memberUpdates.avatarDataUrl = validAvatar;
          }
          batch.update(doc(db, 'rooms', activeRoomId, 'members', uid), memberUpdates);
          if (!isHost) {
            batch.update(doc(db, 'rooms', activeRoomId), {
              guestName: cleanName,
              updatedAt: serverTimestamp(),
            });
          } else {
            const aliasPayload: Record<string, unknown> = {
              roomId: activeRoomId,
              settingId: 'hostAlias',
              updatedBy: uid,
              displayName: cleanName,
              updatedAt: serverTimestamp(),
            };
            const finalHostAvatar = validAvatar ?? currentMember?.avatarDataUrl ?? hostAlias?.avatarDataUrl;
            if (finalHostAvatar) {
              aliasPayload.avatarDataUrl = finalHostAvatar;
            }
            batch.set(doc(db, 'rooms', activeRoomId, 'settings', 'hostAlias'), aliasPayload);
          }
          batch.set(
            doc(db, 'users', uid),
            {
              ownerId: uid,
              activeRoomId,
              displayName: cleanName,
              updatedAt: serverTimestamp(),
            },
            {merge: true}
          );
        } else if (partnerMember) {
          const partnerUpdates: Record<string, unknown> = {
            displayName: cleanName,
            updatedAt: serverTimestamp(),
          };
          if (validAvatar && validAvatar !== partnerMember.avatarDataUrl) {
            partnerUpdates.avatarDataUrl = validAvatar;
          }
          batch.update(
            doc(db, 'rooms', activeRoomId, 'members', partnerMember.userId),
            partnerUpdates
          );
          if (partnerMember.role === 'member') {
            batch.update(doc(db, 'rooms', activeRoomId), {
              guestName: cleanName,
              updatedAt: serverTimestamp(),
            });
          } else {
            const aliasPayload: Record<string, unknown> = {
              roomId: activeRoomId,
              settingId: 'hostAlias',
              updatedBy: uid,
              displayName: cleanName,
              updatedAt: serverTimestamp(),
            };
            const finalHostAvatar = validAvatar ?? partnerMember.avatarDataUrl ?? hostAlias?.avatarDataUrl;
            if (finalHostAvatar) {
              aliasPayload.avatarDataUrl = finalHostAvatar;
            }
            batch.set(doc(db, 'rooms', activeRoomId, 'settings', 'hostAlias'), aliasPayload);
          }
        } else if (!isHost) {
          const aliasPayload: Record<string, unknown> = {
            roomId: activeRoomId,
            settingId: 'hostAlias',
            updatedBy: uid,
            displayName: cleanName,
            updatedAt: serverTimestamp(),
          };
          const finalHostAvatar = validAvatar ?? hostAlias?.avatarDataUrl;
          if (finalHostAvatar) {
            aliasPayload.avatarDataUrl = finalHostAvatar;
          }
          batch.set(doc(db, 'rooms', activeRoomId, 'settings', 'hostAlias'), aliasPayload);
        }

        await batch.commit();
        setShowProfileModal(false);
        showNotice('প্রোফাইল আপডেট হয়েছে।');
      } catch (error) {
        showNotice('প্রোফাইল সংরক্ষণ করা যায়নি।');
        try {
          handleFirestoreError(error, OperationType.UPDATE, targetPath);
        } catch (wrapped) {
          if (wrapped instanceof Error && wrapped.message.includes('Missing or insufficient permissions')) {
            setFirestoreFatalError(wrapped);
          }
        }
      } finally {
        setIsSavingProfile(false);
      }
    },
    [uid, activeRoomId, isHost, currentMember, partnerMember, hostAlias, showNotice]
  );

  const handleStartReply = useCallback((message: ChatMessage) => {
    setEditingMessage(null);
    setReplyingTo(message);
    setActiveReactionId(null);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  const handleStartEdit = useCallback(
    (message: ChatMessage) => {
      if (!message.isMine || !message.text) return;
      setTypingStatus(false);
      setReplyingTo(null);
      setEditingMessage(message);
      setDraft(message.text);
      setActiveReactionId(null);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    },
    [setTypingStatus]
  );

  const handleCancelEdit = useCallback(() => {
    setEditingMessage(null);
    setDraft('');
  }, []);

  const handleJumpToMessage = useCallback(
    (messageId: string) => {
      const idxInAll = rawMessages.findIndex((m) => m.id === messageId);
      if (idxInAll >= 0) {
        const needed = rawMessages.length - idxInAll + 5;
        if (needed > visibleCount) {
          setVisibleCount(Math.min(rawMessages.length, needed));
        }
      }
      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          const el = document.getElementById(`msg-${messageId}`);
          if (!el) return;
          el.scrollIntoView({behavior: 'smooth', block: 'center'});
          setHighlightedMessageId(messageId);
          if (highlightTimerRef.current !== null) {
            window.clearTimeout(highlightTimerRef.current);
          }
          highlightTimerRef.current = window.setTimeout(() => {
            setHighlightedMessageId(null);
            highlightTimerRef.current = null;
          }, 1500);
        }, 60);
      });
    },
    [rawMessages, visibleCount]
  );

  const handleSendText = useCallback(async () => {
    if (!uid || !activeRoomId || isSending) return;
    const trimmed = draft.trim().slice(0, MAX_TEXT_LENGTH);
    if (!trimmed) return;
    void maybeEnableNotificationsOnGesture();

    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    setTypingStatus(false);

    // Edit existing message mode
    if (editingMessage) {
      const targetId = editingMessage.id;
      const messagePath = `rooms/${activeRoomId}/messages/${targetId}`;
      if (trimmed === (editingMessage.text || '').trim()) {
        setEditingMessage(null);
        setDraft('');
        return;
      }

      setDraft('');
      setEditingMessage(null);
      setShowEmojiPicker(false);
      setIsSending(true);

      try {
        await updateDoc(doc(db, messagePath), {
          text: trimmed,
          edited: true,
          updatedAt: serverTimestamp(),
        });
        patchLocalMessage(editingMessage.id, (m) => ({...m, text: trimmed, edited: true}));
        showNotice('মেসেজ এডিট হয়েছে।');
      } catch (error) {
        setDraft(trimmed);
        setEditingMessage(editingMessage);
        showNotice('মেসেজ এডিট করা যায়নি।');
        try {
          handleFirestoreError(error, OperationType.UPDATE, messagePath);
        } catch (wrapped) {
          if (wrapped instanceof Error && wrapped.message.includes('Missing or insufficient permissions')) {
            setFirestoreFatalError(wrapped);
          }
        }
      } finally {
        setIsSending(false);
      }
      return;
    }

    // Normal send new text message
    const messageId = createMessageId();
    const messagePath = `rooms/${activeRoomId}/messages/${messageId}`;
    const replyTo = buildReplyPayload(replyingTo);

    const payload: Record<string, unknown> = {
      roomId: activeRoomId,
      senderId: uid,
      senderName: myDisplayName,
      text: trimmed,
      hasImage: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyTo = replyTo;
    }

    setDraft('');
    setReplyingTo(null);
    setShowEmojiPicker(false);
    setActiveReactionId(null);
    setIsSending(true);
    nearBottomRef.current = true;

    try {
      lastSelfWriteAtRef.current = Date.now();
      const batch = writeBatch(db);
      batch.set(doc(db, messagePath), payload);
      batch.update(doc(db, 'rooms', activeRoomId), {
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      playSendSound();
      window.requestAnimationFrame(() => scrollToBottomNow('smooth'));
    } catch (error) {
      setDraft(trimmed);
      showNotice('মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।');
      try {
        handleFirestoreError(error, OperationType.CREATE, messagePath);
      } catch (wrapped) {
        if (wrapped instanceof Error && wrapped.message.includes('Missing or insufficient permissions')) {
          setFirestoreFatalError(wrapped);
        }
      }
    } finally {
      setIsSending(false);
    }
  }, [
    uid,
    activeRoomId,
    myDisplayName,
    isSending,
    draft,
    editingMessage,
    replyingTo,
    setTypingStatus,
    scrollToBottomNow,
    showNotice,
  ]);

  const processImageFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      const imageFiles = files.filter((file) => file.type.startsWith('image/'));

      if (imageFiles.length === 0) {
        showNotice('শুধু ছবি ফাইল (JPG, PNG, WebP, GIF) পাঠানো যাবে।');
        return;
      }

      const loaded: PendingImage[] = [];
      for (const file of imageFiles) {
        try {
          const {dataUrl, mimeType} = await compressImageFile(file);
          loaded.push({
            id: createMessageId(),
            dataUrl,
            mimeType,
            name: sanitizeImageName(file.name || 'image.jpg'),
            caption: '',
          });
        } catch (err) {
          showNotice(err instanceof Error ? err.message : 'একটি ছবি লোড করা যায়নি।');
        }
      }

      if (loaded.length > 0) {
        setPendingImages((prev) => {
          const next = [...prev, ...loaded];
          if (prev.length === 0) {
            setActivePreviewIndex(0);
          } else {
            setActivePreviewIndex(prev.length);
          }
          return next;
        });
        setShowEmojiPicker(false);
        setActiveReactionId(null);
      }
    },
    [showNotice]
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      suppressBlurLockRef.current = false;
      if (e.target.files && e.target.files.length > 0) {
        void processImageFiles(e.target.files);
      }
      e.target.value = '';
    },
    [processImageFiles]
  );

  const openImagePicker = useCallback(() => {
    suppressBlurLockRef.current = true;
    fileInputRef.current?.click();
  }, []);

  const handleSendPendingImages = useCallback(async () => {
    if (!uid || !activeRoomId || pendingImages.length === 0 || isSending) return;

    const toSend = [...pendingImages];
    const replyPayload = buildReplyPayload(replyingTo);

    setTypingStatus(false);
    setPendingImages([]);
    setReplyingTo(null);
    setEditingMessage(null);
    setActivePreviewIndex(0);
    setActiveReactionId(null);
    setIsSending(true);
    nearBottomRef.current = true;

    const cacheUpdates: Record<string, string> = {};
    for (const img of toSend) {
      cacheUpdates[img.id] = img.dataUrl;
    }
    setMediaMap((prev) => ({...prev, ...cacheUpdates}));

    try {
      for (let i = 0; i < toSend.length; i += 1) {
        const img = toSend[i];
        const safeName = sanitizeImageName(img.name).slice(0, MAX_IMAGE_NAME_LENGTH);
        const trimmedCaption = img.caption.trim().slice(0, MAX_TEXT_LENGTH);

        const msgPayload: Record<string, unknown> = {
          roomId: activeRoomId,
          senderId: uid,
          senderName: myDisplayName,
          hasImage: true,
          imageName: safeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (trimmedCaption.length > 0) {
          msgPayload.text = trimmedCaption;
        }
        if (i === 0 && replyPayload) {
          msgPayload.replyTo = replyPayload;
        }

        const mediaPayload: Record<string, unknown> = {
          roomId: activeRoomId,
          senderId: uid,
          messageId: img.id,
          dataUrl: img.dataUrl,
          mimeType: img.mimeType,
          imageName: safeName,
          createdAt: serverTimestamp(),
        };

        const batch = writeBatch(db);
        batch.set(doc(db, 'rooms', activeRoomId, 'messages', img.id), msgPayload);
        batch.set(doc(db, 'rooms', activeRoomId, 'messageMedia', img.id), mediaPayload);
        if (i === toSend.length - 1) {
          lastSelfWriteAtRef.current = Date.now();
          batch.update(doc(db, 'rooms', activeRoomId), {
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      playSendSound();
      window.requestAnimationFrame(() => scrollToBottomNow('smooth'));
    } catch (error) {
      showNotice('ছবি পাঠানো যায়নি। আবার চেষ্টা করুন।');
      try {
        handleFirestoreError(error, OperationType.WRITE, `rooms/${activeRoomId}/messages`);
      } catch (wrapped) {
        if (wrapped instanceof Error && wrapped.message.includes('Missing or insufficient permissions')) {
          setFirestoreFatalError(wrapped);
        }
      }
    } finally {
      setIsSending(false);
    }
  }, [
    uid,
    activeRoomId,
    myDisplayName,
    pendingImages,
    replyingTo,
    isSending,
    setTypingStatus,
    scrollToBottomNow,
    showNotice,
  ]);

  const handleUpdateCaption = useCallback((id: string, caption: string) => {
    setPendingImages((prev) =>
      prev.map((item) =>
        item.id === id ? {...item, caption: caption.slice(0, MAX_TEXT_LENGTH)} : item
      )
    );
  }, []);

  const handleRemovePendingImage = useCallback((id: string) => {
    setPendingImages((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      const next = prev.filter((item) => item.id !== id);
      setActivePreviewIndex((curr) => {
        if (next.length === 0) return 0;
        if (idx <= curr) return Math.max(0, curr - 1);
        return Math.min(curr, next.length - 1);
      });
      return next;
    });
  }, []);

  const handleToggleReaction = useCallback(
    async (id: string, emoji: string) => {
      if (!uid || !activeRoomId) return;
      if (!(ALLOWED_REACTIONS as readonly string[]).includes(emoji)) return;

      const target = rawMessages.find((item) => item.id === id);
      if (!target) return;

      const field = currentRole === 'owner' ? 'ownerReaction' : 'memberReaction';
      const existingEmoji = currentRole === 'owner' ? target.ownerReaction : target.memberReaction;
      const removing = existingEmoji === emoji;
      const messagePath = `rooms/${activeRoomId}/messages/${id}`;
      setActiveReactionId(null);

      try {
        await updateDoc(doc(db, messagePath), {
          [field]: removing ? deleteField() : emoji,
          updatedAt: serverTimestamp(),
        });
        patchLocalMessage(id, (m) => ({
          ...m,
          [field]: removing ? undefined : emoji,
        }));
      } catch (error) {
        showNotice('রিঅ্যাকশন সংরক্ষণ করা যায়নি।');
        try {
          handleFirestoreError(error, OperationType.UPDATE, messagePath);
        } catch (wrapped) {
          if (wrapped instanceof Error && wrapped.message.includes('Missing or insufficient permissions')) {
            setFirestoreFatalError(wrapped);
          }
        }
      }
    },
    [uid, activeRoomId, currentRole, rawMessages, showNotice, patchLocalMessage]
  );

  // Mobile Enter inserts newline; Desktop Enter sends (Shift+Enter inserts newline)
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey && !isMobileInput) {
        e.preventDefault();
        void handleSendText();
      } else if (e.key === 'Escape') {
        if (editingMessage) {
          e.preventDefault();
          handleCancelEdit();
        } else if (replyingTo) {
          e.preventDefault();
          setReplyingTo(null);
        }
      }
    },
    [isMobileInput, handleSendText, editingMessage, handleCancelEdit, replyingTo]
  );

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void processImageFiles(imageFiles);
      }
    },
    [processImageFiles]
  );

  const handleDragEnter = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        void processImageFiles(e.dataTransfer.files);
      }
    },
    [processImageFiles]
  );

  const handleInsertEmoji = useCallback(
    (emoji: string) => {
      const el = textareaRef.current;
      if (!el) {
        handleDraftChange((draft + emoji).slice(0, MAX_TEXT_LENGTH));
        return;
      }
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const nextValue = (draft.slice(0, start) + emoji + draft.slice(end)).slice(
        0,
        MAX_TEXT_LENGTH
      );
      handleDraftChange(nextValue);
      window.requestAnimationFrame(() => {
        el.focus();
        const pos = start + emoji.length;
        el.setSelectionRange(pos, pos);
      });
    },
    [draft, handleDraftChange]
  );

  const groupedMessages = useMemo(() => {
    const groups: Array<{dateKey: string; dateLabel: string; items: ChatMessage[]}> = [];
    for (const msg of visibleMessages) {
      const dateKey = getDateKey(msg.timestamp);
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.dateKey !== dateKey) {
        groups.push({
          dateKey,
          dateLabel: formatDateSeparator(msg.timestamp),
          items: [msg],
        });
      } else {
        lastGroup.items.push(msg);
      }
    }
    return groups;
  }, [visibleMessages]);

  const messageImageMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allMessagesWithMedia) {
      if (item.image) {
        map.set(item.id, item.image);
      }
    }
    return map;
  }, [allMessagesWithMedia]);

  const handleOpenProfile = (tab: 'me' | 'partner') => {
    setProfileInitialTab(tab);
    setShowProfileModal(true);
  };

  const handlePreviewImage = (url: string, label: string) => {
    setLightboxMessage({
      id: 'profile-preview',
      roomId: activeRoomId || 'profile',
      senderId: uid || 'me',
      senderName: label,
      isMine: true,
      image: url,
      text: label,
      imageName: 'profile-photo.jpg',
      timestamp: Date.now(),
    });
  };

  const renderHeaderAvatar = (src: string) => (
    <div className="w-[42px] h-[42px] rounded-full overflow-hidden shrink-0 bg-[#DFE5E7]/30 ring-1 ring-white/25">
      {!avatarError ? (
        <img
          src={src}
          alt={headerTitle}
          referrerPolicy="no-referrer"
          onError={() => setAvatarError(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <span className="w-full h-full flex items-center justify-center text-[15px] text-white">
          {headerTitle.slice(0, 1) || 'চ'}
        </span>
      )}
    </div>
  );

  // Wrong PIN triggers festive New Year greeting with a button back to the PIN page
  if (showNewYearGreeting) {
    return (
      <NewYearGreetingScreen
        onBackToPin={() => {
          setShowNewYearGreeting(false);
          setRoomError(null);
        }}
      />
    );
  }

  // Wait neutrally while Firebase Auth restores session or processes redirect result
  if (!authReady) {
    return (
      <div
        className={`h-[100dvh] w-full flex flex-col items-center justify-center p-5 font-sans ${
          darkMode ? 'bg-[#111B21] text-[#8696A0]' : 'bg-[#F4F5F7] text-[#6B7280]'
        }`}
      >
        <div className="flex items-center gap-1.5" aria-label="লোড হচ্ছে">
          <span
            className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
            style={{animationDelay: '0ms'}}
          />
          <span
            className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
            style={{animationDelay: '180ms'}}
          />
          <span
            className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
            style={{animationDelay: '360ms'}}
          />
        </div>
      </div>
    );
  }

  // Show Google Sign-In only once auth confirms there is no active session
  if (!user) {
    return (
      <div
        className={`h-[100dvh] w-full flex items-center justify-center p-4 font-sans ${
          darkMode ? 'bg-[#111B21] text-[#E9EDEF]' : 'bg-[#F4F5F7] text-[#111827]'
        }`}
      >
        <div
          className={`w-full max-w-[340px] rounded-[16px] p-7 text-center shadow-[0_2px_16px_rgba(17,24,39,0.12)] animate-panel-in ${
            darkMode ? 'bg-[#202C33]' : 'bg-white'
          }`}
        >
          <div
            className={`w-[48px] h-[48px] rounded-full mx-auto mb-4 flex items-center justify-center ${
              darkMode ? 'bg-[#2A3942] text-[#E9EDEF]' : 'bg-[#F3F4F6] text-[#374151]'
            }`}
          >
            <Lock className="w-[21px] h-[21px]" />
          </div>

          <h1 className="text-[20px] font-medium mb-1.5">সাইন ইন করুন</h1>
          <p
            className={`text-[13.5px] leading-[20px] mb-6 ${
              darkMode ? 'text-[#8696A0]' : 'text-[#6B7280]'
            }`}
          >
            চ্যাটে প্রবেশ করতে আপনার গুগল অ্যাকাউন্ট দিয়ে সাইন ইন করুন।
          </p>

          {authError && (
            <p className="text-[13px] text-[#DC2626] mb-4">{authError}</p>
          )}

          <button
            type="button"
            onClick={() => void handleSignIn()}
            disabled={isSigningIn}
            className="w-full h-[46px] px-5 rounded-full bg-[#008069] hover:bg-[#006B58] disabled:opacity-60 text-white text-[14.5px] font-medium flex items-center justify-center transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A884]"
          >
            <span>{isSigningIn ? 'অপেক্ষা করুন...' : 'Google দিয়ে চালিয়ে যান'}</span>
          </button>
        </div>
      </div>
    );
  }

  // Render PIN lock screen when PIN lock is enabled and user has not entered 0000 yet
  if (pinLockEnabled && (!isUnlocked || !user)) {
    return (
      <PinLockScreen
        isUnlocking={roomActionLoading || (!authReady && Boolean(pendingPin))}
        error={roomError}
        showSignOut={Boolean(user)}
        onClearError={() => setRoomError(null)}
        onSubmitPin={handleUnlockWithPin}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  // Wait neutrally while auth or fixed room initializes (either PIN=0000 entered or direct entry enabled)
  if (
    !authReady ||
    !user ||
    roomActionLoading ||
    (isHost ? !hostRoomsLoaded : !activeRoomId)
  ) {
    return (
      <div
        className={`h-[100dvh] w-full flex flex-col items-center justify-center p-5 font-sans ${
          darkMode ? 'bg-[#111B21] text-[#8696A0]' : 'bg-[#F4F5F7] text-[#6B7280]'
        }`}
      >
        {roomError ? (
          <div
            className={`w-full max-w-[320px] rounded-[16px] p-6 text-center shadow-lg ${
              darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111827]'
            }`}
          >
            <p className="text-[14px] mb-4">{roomError}</p>
            <button
              type="button"
              onClick={() => {
                setRoomError(null);
                if (!isHost) {
                  void openGuestFixedRoom();
                }
              }}
              className="w-full h-[42px] rounded-full bg-[#008069] hover:bg-[#006B58] text-white text-[14px] cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5" aria-label="লোড হচ্ছে">
            <span
              className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
              style={{animationDelay: '0ms'}}
            />
            <span
              className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
              style={{animationDelay: '180ms'}}
            />
            <span
              className="w-[7px] h-[7px] rounded-full bg-[#9CA3AF] animate-typing-dot"
              style={{animationDelay: '360ms'}}
            />
          </div>
        )}
      </div>
    );
  }

  const hasDraftText = draft.trim().length > 0;
  const composerDisabled = !activeRoomId;

  return (
    <div
      className={`fixed inset-x-0 top-[var(--app-vv-top,0px)] h-[var(--app-vv-height,100dvh)] w-full flex flex-col overflow-hidden ${
        darkMode ? 'bg-[#0B141A] wa-wallpaper-dark' : 'bg-[#EFEAE2] wa-wallpaper'
      }`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        if (activeReactionId !== null) setActiveReactionId(null);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Top WhatsApp Header (click avatar/name to view/edit both profiles) */}
      <header
        className={`h-[60px] shrink-0 text-white px-3 sm:px-5 flex items-center justify-between shadow-[0_1px_2px_rgba(11,20,26,0.18)] z-20 ${
          darkMode ? 'bg-[#202C33]' : 'bg-[#008069]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (activeRoomId) {
              handleOpenProfile(partnerMember || !isHost ? 'partner' : 'me');
            }
          }}
          aria-label="প্রোফাইল খুলুন"
          className="flex items-center gap-3 min-w-0 text-left py-1 pr-3 rounded-[8px] hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        >
          {renderHeaderAvatar(headerAvatarSrc)}
          <div className="min-w-0">
            <h1 className="text-[17.5px] font-normal leading-tight tracking-[-0.01em] truncate whitespace-nowrap">
              {headerTitle}
            </h1>
            {isPartnerTyping ? (
              <p className="text-[12.5px] text-[#B7F4E2] leading-tight whitespace-nowrap">
                টাইপ করছেন...
              </p>
            ) : isPartnerOnline ? (
              <p className="text-[12.5px] text-[#E7F8F3] leading-tight whitespace-nowrap">
                অনলাইন
              </p>
            ) : partnerMember?.lastSeenAt ? (
              <p className="text-[12px] text-white/80 leading-tight truncate whitespace-nowrap">
                {formatLastSeen(partnerMember.lastSeenAt)}
              </p>
            ) : !isHost ? (
              <p className="text-[12px] text-white/75 leading-tight truncate whitespace-nowrap">
                {FIXED_HOST_EMAIL}
              </p>
            ) : null}
          </div>
        </button>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => void handleNotificationToggle()}
            aria-label={notificationsActive ? 'নোটিফিকেশন বন্ধ করুন' : 'নোটিফিকেশন চালু করুন'}
            aria-pressed={notificationsActive}
            title={notificationsActive ? 'নোটিফিকেশন চালু আছে' : 'নোটিফিকেশন বন্ধ আছে'}
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
          >
            {notificationsActive ? (
              <Bell className="w-[20px] h-[20px] text-[#B7F4E2]" />
            ) : (
              <BellOff className="w-[20px] h-[20px] text-white/75" />
            )}
          </button>

          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu((prev) => !prev);
              }}
              aria-label="মেনু"
              aria-expanded={showMenu}
              className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showMenu && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute right-0 top-[50px] w-[248px] rounded-[8px] shadow-[0_4px_18px_rgba(11,20,26,0.24)] py-1.5 z-30 animate-panel-in ${
                  darkMode
                    ? 'bg-[#233138] text-[#E9EDEF] border border-white/10'
                    : 'bg-white text-[#3B4A54]'
                }`}
              >
                {activeRoomId && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      handleOpenProfile('me');
                    }}
                    className={`w-full px-4 py-2.5 text-left text-[15px] flex items-center gap-3 cursor-pointer transition-colors ${
                      darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                    }`}
                  >
                    <Camera className={`w-4 h-4 ${darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'}`} />
                    <span className="whitespace-nowrap">আমার প্রোফাইল</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleTogglePinLock}
                  className={`w-full px-4 py-2.5 text-left text-[15px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <KeyRound className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'}`} />
                    <span className="whitespace-nowrap">পাসওয়ার্ড লক</span>
                  </span>
                  <span
                    className={`text-[12.5px] font-medium shrink-0 ${
                      pinLockEnabled ? 'text-[#00A884]' : darkMode ? 'text-[#8696A0]' : 'text-[#667781]'
                    }`}
                  >
                    {pinLockEnabled ? 'চালু' : 'বন্ধ'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  className={`w-full px-4 py-2.5 text-left text-[15px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {darkMode ? (
                      <Sun className="w-4 h-4 shrink-0 text-[#00A884]" />
                    ) : (
                      <Moon className="w-4 h-4 shrink-0 text-[#54656F]" />
                    )}
                    <span className="whitespace-nowrap">ডার্ক মোড</span>
                  </span>
                  <span
                    className={`text-[12.5px] font-medium shrink-0 ${
                      darkMode ? 'text-[#00A884]' : 'text-[#667781]'
                    }`}
                  >
                    {darkMode ? 'চালু' : 'বন্ধ'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    setShowThemeModal(true);
                  }}
                  className={`w-full px-4 py-2.5 text-left text-[15px] flex items-center gap-3 cursor-pointer transition-colors ${
                    darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                  }`}
                >
                  <Palette className={`w-4 h-4 ${darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'}`} />
                  <span className="whitespace-nowrap">থিম</span>
                </button>

                {isHost && hostRooms.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      setShowHostRoomsModal(true);
                    }}
                    className={`w-full px-4 py-2.5 text-left text-[15px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Users className={`w-4 h-4 shrink-0 ${darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'}`} />
                      <span className="whitespace-nowrap">চ্যাট তালিকা</span>
                    </span>
                    <span className="text-[12.5px] text-[#00A884] font-medium shrink-0">
                      {hostRooms.length}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Custom uploaded theme wallpaper layer pinned behind scrolling messages & transparent composer */}
      {themeWallpaper && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-[60px] bottom-0 overflow-hidden flex items-center justify-center z-0"
        >
          <img
            src={themeWallpaper}
            alt=""
            style={{transform: `scale(${themeScale / 100})`}}
            className="w-full h-full object-cover"
          />
          <div
            className={`absolute inset-0 ${
              darkMode ? 'bg-[#0B141A]/45' : 'bg-black/10'
            }`}
          />
        </div>
      )}

      {/* Main Scrollable Chat Canvas */}
      <main
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain bg-transparent ${
          darkMode ? 'wa-scroll-dark' : 'wa-scroll'
        }`}
      >

        <div className="relative z-10 min-h-full w-full max-w-[920px] mx-auto px-3 sm:px-6 md:px-10 py-4 flex flex-col">
          {isLoadingMessages ? (
            <div className="flex-1 flex items-center justify-center">
              <div
                className={`text-[14px] px-4 py-2 rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.12)] ${
                  darkMode ? 'bg-[#182229]/95 text-[#D1D7DB]' : 'bg-white/95 text-[#54656F]'
                }`}
              >
                মেসেজ লোড হচ্ছে...
              </div>
            </div>
          ) : !activeRoomId && isHost ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 py-10">
              <div
                className={`text-[13px] px-3.5 py-1 rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
                  darkMode ? 'bg-[#182229]/95 text-[#8696A0]' : 'bg-white/95 text-[#54656F]'
                }`}
              >
                আজ
              </div>
              <div
                className={`text-[14px] leading-[21px] px-4 py-2.5 rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.12)] max-w-[360px] text-center ${
                  darkMode ? 'bg-[#182229]/95 text-[#D1D7DB]' : 'bg-[#FFEECD]/95 text-[#54656F]'
                }`}
              >
                এখনও কেউ মেসেজ পাঠায়নি। কেউ মেসেজ পাঠালে সাথে সাথে এখানে চলে আসবে।
              </div>
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 py-10">
              <div
                className={`text-[13px] px-3.5 py-1 rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
                  darkMode ? 'bg-[#182229]/95 text-[#8696A0]' : 'bg-white/95 text-[#54656F]'
                }`}
              >
                আজ
              </div>
              <div
                className={`text-[14px] leading-[21px] px-4 py-2.5 rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.12)] max-w-[360px] text-center ${
                  darkMode ? 'bg-[#182229]/95 text-[#D1D7DB]' : 'bg-[#FFEECD]/95 text-[#54656F]'
                }`}
              >
                {partnerMember
                  ? `${partnerMember.displayName} যুক্ত হয়েছেন। এখন নিচে লিখে মেসেজ বা ছবি পাঠান।`
                  : 'এখনই নিচে লিখে মেসেজ বা ছবি পাঠাতে পারেন।'}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-end pt-6">
              {/* Older messages loader button / indicator */}
              {(hiddenOlderCount > 0 || (hasMoreRemote && navigator.onLine)) && (
                <div className="flex justify-center mb-3">
                  <button
                    type="button"
                    disabled={isLoadingOlder}
                    onClick={() => void loadOlderMessages()}
                    className={`text-[12.5px] px-3.5 py-1.5 rounded-full shadow-[0_1px_1px_rgba(11,20,26,0.14)] cursor-pointer transition-colors ${
                      darkMode
                        ? 'bg-[#182229]/95 hover:bg-[#202C33] text-[#00A884]'
                        : 'bg-white/95 hover:bg-white text-[#008069]'
                    }`}
                  >
                    {isLoadingOlder
                      ? 'আগের মেসেজ লোড হচ্ছে...'
                      : hiddenOlderCount > 0
                        ? `আগের মেসেজ দেখুন (${hiddenOlderCount})`
                        : 'আরও পুরোনো মেসেজ দেখুন'}
                  </button>
                </div>
              )}

              {groupedMessages.map((group) => (
                <section key={group.dateKey} className="mb-3">
                  <div className="flex justify-center my-2.5 sticky top-1 z-10">
                    <span
                      className={`text-[13px] leading-none px-3 py-[6px] rounded-[7.5px] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
                        darkMode ? 'bg-[#182229]/95 text-[#8696A0]' : 'bg-white/95 text-[#54656F]'
                      }`}
                    >
                      {group.dateLabel}
                    </span>
                  </div>

                  <div className="flex flex-col">
                    {group.items.map((message, idx) => {
                      const prev = idx > 0 ? group.items[idx - 1] : null;
                      const showTail = !prev || prev.senderId !== message.senderId;
                      return (
                        <MessageBubble
                          key={message.id}
                          message={message}
                          currentUid={user.uid}
                          currentRole={currentRole}
                          showTail={showTail}
                          darkMode={darkMode}
                          isReactionPickerOpen={activeReactionId === message.id}
                          isHighlighted={highlightedMessageId === message.id}
                          replyTargetImage={
                            message.replyTo ? messageImageMap.get(message.replyTo.id) : undefined
                          }
                          onOpenReactionPicker={(id) => setActiveReactionId(id)}
                          onCloseReactionPicker={() => setActiveReactionId(null)}
                          onSelectReaction={(id, emoji) => void handleToggleReaction(id, emoji)}
                          onReply={handleStartReply}
                          onEdit={handleStartEdit}
                          onJumpToMessage={handleJumpToMessage}
                          onImageClick={setLightboxMessage}
                        />
                      );
                    })}
                  </div>
                </section>
              ))}

              {/* Incoming live typing indicator bubble */}
              {isPartnerTyping && (
                <div className="flex justify-start mt-1 mb-2 animate-panel-in" aria-live="polite">
                  <div
                    className={`relative rounded-[8px] rounded-tl-none px-3.5 py-2.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] flex items-center gap-1.5 ${
                      darkMode ? 'bg-[#202C33]' : 'bg-white'
                    }`}
                  >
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
                    <span
                      className={`w-[7px] h-[7px] rounded-full animate-typing-dot ${
                        darkMode ? 'bg-[#8696A0]' : 'bg-[#667781]'
                      }`}
                      style={{animationDelay: '0ms'}}
                    />
                    <span
                      className={`w-[7px] h-[7px] rounded-full animate-typing-dot ${
                        darkMode ? 'bg-[#8696A0]' : 'bg-[#667781]'
                      }`}
                      style={{animationDelay: '180ms'}}
                    />
                    <span
                      className={`w-[7px] h-[7px] rounded-full animate-typing-dot ${
                        darkMode ? 'bg-[#8696A0]' : 'bg-[#667781]'
                      }`}
                      style={{animationDelay: '360ms'}}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          <div ref={bottomAnchorRef} />
        </div>

        {/* Inline notice */}
        {notice && (
          <div
            role="status"
            className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-30 bg-[#111B21]/92 text-white text-[14px] px-4 py-2 rounded-[8px] shadow-lg flex items-center gap-2 max-w-[90vw] animate-panel-in border border-white/10"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="বন্ধ করুন"
              className="text-white/75 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </main>

      {/* Scroll-to-bottom floating button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottomNow('smooth')}
          aria-label="নিচে যান"
          className={`absolute right-4 sm:right-6 bottom-[78px] z-20 w-[42px] h-[42px] rounded-full shadow-[0_1px_3px_rgba(11,20,26,0.22)] flex items-center justify-center transition-transform active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
            darkMode
              ? 'bg-[#202C33] text-[#8696A0] hover:bg-[#2A3942]'
              : 'bg-white text-[#54656F] hover:bg-[#F5F6F6]'
          }`}
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      )}

      {/* Drag & drop overlay */}
      {isDragging && !composerDisabled && (
        <div className="fixed inset-0 z-40 bg-[#008069]/18 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div
            className={`rounded-[12px] px-8 py-6 shadow-xl text-center border-2 border-dashed border-[#008069] ${
              darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111B21]'
            }`}
          >
            <ImagePlus className="w-9 h-9 text-[#008069] mx-auto mb-2" />
            <p className="text-[16px]">ছবি পাঠাতে এখানে ছেড়ে দিন</p>
          </div>
        </div>
      )}

      {/* Bottom Transparent WhatsApp Composer Bar */}
      <footer className="relative shrink-0 px-2.5 sm:px-4 pt-1.5 pb-2.5 z-20 bg-transparent">
        <div className="max-w-[920px] mx-auto flex flex-col gap-2">
          {/* Edit Mode Banner */}
          {editingMessage && (
            <div
              className={`flex items-stretch justify-between gap-2 rounded-[10px] overflow-hidden shadow-[0_1px_2px_rgba(11,20,26,0.1)] border border-[#00A884]/25 border-l-[3.5px] border-l-[#00A884] animate-panel-in ${
                darkMode ? 'bg-[#182229]' : 'bg-white'
              }`}
            >
              <div className={`flex-1 min-w-0 px-3 py-2 ${darkMode ? 'bg-[#182229]' : 'bg-[#F5F6F6]'}`}>
                <p className="text-[13px] font-bold leading-[18px] text-[#00A884] flex items-center gap-1.5">
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>মেসেজ এডিট করুন</span>
                </p>
                <p
                  className={`text-[13.5px] leading-[20px] line-clamp-2 break-words whitespace-pre-wrap mt-0.5 ${
                    darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
                  }`}
                >
                  {editingMessage.text}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCancelEdit}
                aria-label="এডিট বাতিল করুন"
                title="বাতিল করুন"
                className={`shrink-0 w-[40px] flex items-center justify-center transition-colors cursor-pointer ${
                  darkMode ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/5' : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Quoted Reply Preview Bar */}
          {replyingTo && !editingMessage && (
            <div
              className={`flex items-stretch justify-between gap-2 rounded-[10px] overflow-hidden shadow-[0_1px_2px_rgba(11,20,26,0.1)] border border-[#00A884]/25 border-l-[3.5px] border-l-[#00A884] animate-panel-in ${
                darkMode ? 'bg-[#182229]' : 'bg-white'
              }`}
            >
              <div className={`flex-1 min-w-0 px-3 py-2 ${darkMode ? 'bg-[#182229]' : 'bg-[#F5F6F6]'}`}>
                <p className="text-[13px] font-bold leading-[18px] text-[#00A884] truncate">
                  {replyingTo.isMine ? 'আপনি' : replyingTo.senderName}
                </p>
                <p
                  className={`text-[13.5px] leading-[20px] flex items-start gap-1.5 mt-0.5 ${
                    darkMode ? 'text-[#8696A0]' : 'text-[#54656F]'
                  }`}
                >
                  {(replyingTo.hasImage || replyingTo.image) && (
                    <ImageIcon className="w-3.5 h-3.5 shrink-0 mt-[3px]" />
                  )}
                  <span className="min-w-0 line-clamp-2 break-words whitespace-pre-wrap">
                    {replyingTo.text
                      ? replyingTo.text
                      : replyingTo.hasImage || replyingTo.image
                        ? 'ছবি'
                        : 'মেসেজ'}
                  </span>
                </p>
              </div>
              {replyingTo.image && (
                <img
                  src={replyingTo.image}
                  alt="রিপ্লাই করা ছবি"
                  referrerPolicy="no-referrer"
                  className="w-[52px] h-auto min-h-[52px] object-cover shrink-0"
                />
              )}
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="রিপ্লাই বাতিল করুন"
                title="বাতিল করুন"
                className={`shrink-0 w-[40px] flex items-center justify-center transition-colors cursor-pointer ${
                  darkMode ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/5' : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            {/* Rounded input pill */}
            <div
              className={`relative flex-1 min-w-0 rounded-[24px] shadow-[0_1px_0.5px_rgba(11,20,26,0.08)] flex items-end px-1.5 py-[3px] min-h-[46px] ${
                darkMode ? 'bg-[#2A3942]' : 'bg-white'
              }`}
            >
              <div className="relative shrink-0" ref={emojiRef}>
                <button
                  type="button"
                  disabled={composerDisabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowEmojiPicker((prev) => !prev);
                  }}
                  aria-label="ইমোজি"
                  aria-expanded={showEmojiPicker}
                  className={`w-[40px] h-[40px] rounded-full flex items-center justify-center disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
                    darkMode
                      ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/5'
                      : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
                  }`}
                >
                  <Smile className="w-[22px] h-[22px]" />
                </button>

                {showEmojiPicker && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute bottom-[52px] left-0 w-[280px] sm:w-[312px] rounded-[10px] shadow-[0_4px_18px_rgba(11,20,26,0.22)] p-2.5 grid grid-cols-8 gap-0.5 z-30 animate-panel-in ${
                      darkMode ? 'bg-[#233138] border border-white/10' : 'bg-white'
                    }`}
                  >
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleInsertEmoji(emoji)}
                        className={`h-[34px] rounded-[6px] text-[20px] flex items-center justify-center transition-colors cursor-pointer ${
                          darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F0F2F5]'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <textarea
                ref={textareaRef}
                rows={1}
                disabled={composerDisabled}
                value={draft}
                maxLength={MAX_TEXT_LENGTH}
                enterKeyHint={isMobileInput ? 'enter' : 'send'}
                onFocus={() => {
                  keyboardSyncTimersRef.current.forEach((id) => window.clearTimeout(id));
                  keyboardSyncTimersRef.current = [];
                  if (!nearBottomRef.current) return;
                  for (const delay of [0, 60, 160, 320]) {
                    const id = window.setTimeout(() => {
                      const el = scrollContainerRef.current;
                      if (el && nearBottomRef.current) {
                        el.scrollTop = el.scrollHeight;
                      }
                    }, delay);
                    keyboardSyncTimersRef.current.push(id);
                  }
                }}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={composerDisabled ? 'মেসেজ এলে লেখা যাবে' : 'মেসেজ লিখুন'}
                aria-label="মেসেজ লিখুন"
                className={`flex-1 min-w-0 max-h-[120px] py-[9px] px-1.5 bg-transparent text-[15.5px] leading-[22px] outline-none resize-none ${
                  darkMode
                    ? 'text-[#E9EDEF] placeholder:text-[#8696A0] wa-scroll-dark'
                    : 'text-[#111B21] placeholder:text-[#667781] wa-scroll'
                }`}
              />

              {!editingMessage && (
                <button
                  type="button"
                  disabled={composerDisabled}
                  onClick={openImagePicker}
                  aria-label="ছবি যোগ করুন"
                  title="ছবি পাঠান"
                  className={`shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069] ${
                    darkMode
                      ? 'text-[#8696A0] hover:text-[#E9EDEF] hover:bg-white/5'
                      : 'text-[#54656F] hover:text-[#111B21] hover:bg-black/5'
                  }`}
                >
                  <ImagePlus className="w-[21px] h-[21px]" />
                </button>
              )}
            </div>

            {hasDraftText || editingMessage ? (
              <button
                type="button"
                disabled={composerDisabled || isSending || !hasDraftText}
                onClick={() => void handleSendText()}
                aria-label={editingMessage ? 'এডিট সংরক্ষণ করুন' : 'মেসেজ পাঠান'}
                title={editingMessage ? 'সংরক্ষণ করুন' : 'পাঠান'}
                className="shrink-0 w-[46px] h-[46px] rounded-full bg-[#00A884] hover:bg-[#008F72] disabled:opacity-60 text-white flex items-center justify-center shadow-[0_1px_2px_rgba(11,20,26,0.2)] transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069]"
              >
                {editingMessage ? (
                  <Check className="w-[22px] h-[22px]" />
                ) : (
                  <SendHorizontal className="w-[21px] h-[21px]" />
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={composerDisabled}
                onClick={openImagePicker}
                aria-label="ছবি পাঠান"
                title="ছবি পাঠান"
                className="shrink-0 w-[46px] h-[46px] rounded-full bg-[#00A884] hover:bg-[#008F72] disabled:opacity-50 text-white flex items-center justify-center shadow-[0_1px_2px_rgba(11,20,26,0.2)] transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#008069]"
              >
                <Camera className="w-[21px] h-[21px]" />
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Profile Modal (anyone can view/edit both profiles, including admin) */}
      {showProfileModal && (
        <ProfileModal
          defaultAvatarUrl={DEFAULT_AVATAR_URL}
          myName={myDisplayName}
          myAvatar={myAvatarUrl}
          partnerName={partnerDisplayName}
          partnerAvatar={partnerAvatarUrl}
          canEditPartner={Boolean(partnerMember || !isHost)}
          initialTab={profileInitialTab}
          isSaving={isSavingProfile}
          darkMode={darkMode}
          onSaveProfile={handleSaveProfile}
          onPreviewImage={handlePreviewImage}
          onBeforePickFile={() => {
            suppressBlurLockRef.current = true;
          }}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      {/* Theme Modal (upload wallpaper photo & resize smaller or larger) */}
      {showThemeModal && (
        <ThemeModal
          currentWallpaper={themeWallpaper}
          currentScale={themeScale}
          darkMode={darkMode}
          onBeforePickFile={() => {
            suppressBlurLockRef.current = true;
          }}
          onApply={handleApplyTheme}
          onClose={() => setShowThemeModal(false)}
        />
      )}

      {/* Host Conversation Switcher (only shown if multiple guests messaged the host) */}
      {showHostRoomsModal && isHost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="চ্যাট তালিকা"
          onClick={() => setShowHostRoomsModal(false)}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-panel-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[360px] rounded-[12px] shadow-xl overflow-hidden ${
              darkMode ? 'bg-[#202C33] text-[#E9EDEF]' : 'bg-white text-[#111B21]'
            }`}
          >
            <div
              className={`h-[54px] px-4 flex items-center justify-between text-white ${
                darkMode ? 'bg-[#233138]' : 'bg-[#008069]'
              }`}
            >
              <h2 className="text-[16.5px] font-normal">চ্যাট তালিকা</h2>
              <button
                type="button"
                onClick={() => setShowHostRoomsModal(false)}
                aria-label="বন্ধ করুন"
                className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-[360px] overflow-y-auto py-1">
              {hostRooms.map((room) => {
                const isSelected = room.roomId === activeRoomId;
                return (
                  <button
                    key={room.roomId}
                    type="button"
                    onClick={() => {
                      setShowHostRoomsModal(false);
                      setSelectedHostRoomId(room.roomId);
                      void ensureHostJoinedRoom(room.roomId);
                    }}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      darkMode ? 'hover:bg-[#182229]' : 'hover:bg-[#F5F6F6]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium truncate">{room.guestName}</p>
                      <p className={`text-[12px] ${darkMode ? 'text-[#8696A0]' : 'text-[#667781]'}`}>
                        {room.updatedAt ? formatDateSeparator(room.updatedAt) : 'নতুন'}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-[#00A884] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Image Preview Modal before sending */}
      {pendingImages.length > 0 && (
        <ImagePreviewModal
          images={pendingImages}
          activeIndex={activePreviewIndex}
          onSelectIndex={setActivePreviewIndex}
          onUpdateCaption={handleUpdateCaption}
          onRemoveImage={handleRemovePendingImage}
          onAddMore={openImagePicker}
          onCancel={() => {
            setPendingImages([]);
            setActivePreviewIndex(0);
          }}
          onSend={() => void handleSendPendingImages()}
        />
      )}

      {/* Full-screen Lightbox */}
      {lightboxMessage && (
        <ImageLightbox
          message={lightboxMessage}
          onClose={() => setLightboxMessage(null)}
        />
      )}
    </div>
  );
}
