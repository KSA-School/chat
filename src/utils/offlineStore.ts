import type {ChatMessage, RoomMemberInfo} from '../types';

const DB_NAME = 'photos_local_store_v1';
const DB_VERSION = 1;
const MESSAGES_STORE = 'messages';
const MEMBERS_STORE = 'members';

export const MESSAGE_OFFLINE_DELAY_MS = 3 * 60 * 1000;
const INITIAL_APP_CACHE_DELAY_MS = 12_000;
const STEP_APP_CACHE_DELAY_MS = 2_500;

interface CachedMessageRecord {
  key: string;
  roomId: string;
  id: string;
  senderId: string;
  senderName: string;
  text?: string;
  hasImage?: boolean;
  image?: string;
  imageName?: string;
  edited?: boolean;
  ownerReaction?: string;
  memberReaction?: string;
  replyTo?: ChatMessage['replyTo'];
  timestamp: number;
  savedAt: number;
  signature: string;
}

interface CachedMemberRecord extends RoomMemberInfo {
  key: string;
  roomId: string;
  savedAt: number;
}

export interface CachedMessageMeta {
  savedAt: number;
  hasImageData: boolean;
  signature: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let gradualCacheStarted = false;

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openDB(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(MESSAGES_STORE)) {
          const msgStore = db.createObjectStore(MESSAGES_STORE, {keyPath: 'key'});
          msgStore.createIndex('by_room', 'roomId', {unique: false});
        }
        if (!db.objectStoreNames.contains(MEMBERS_STORE)) {
          const memberStore = db.createObjectStore(MEMBERS_STORE, {keyPath: 'key'});
          memberStore.createIndex('by_room', 'roomId', {unique: false});
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export function computeMessageSignature(msg: ChatMessage): string {
  return JSON.stringify([
    msg.text ?? '',
    Boolean(msg.edited),
    msg.ownerReaction ?? '',
    msg.memberReaction ?? '',
    Boolean(msg.hasImage),
    msg.imageName ?? '',
    msg.replyTo?.id ?? '',
  ]);
}

function readAllByRoom<T>(storeName: string, roomId: string): Promise<T[]> {
  return openDB().then((db) => {
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const index = store.index('by_room');
        const req = index.getAll(roomId);
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  });
}

export async function getCachedMessageMeta(
  roomId: string
): Promise<Map<string, CachedMessageMeta>> {
  const records = await readAllByRoom<CachedMessageRecord>(MESSAGES_STORE, roomId);
  const map = new Map<string, CachedMessageMeta>();
  for (const rec of records) {
    map.set(rec.id, {
      savedAt: rec.savedAt,
      hasImageData: Boolean(rec.image),
      signature: rec.signature,
    });
  }
  return map;
}

export async function loadCachedRoomMessages(
  roomId: string,
  currentUid: string
): Promise<{messages: ChatMessage[]; media: Record<string, string>}> {
  const records = await readAllByRoom<CachedMessageRecord>(MESSAGES_STORE, roomId);
  const media: Record<string, string> = {};
  const messages: ChatMessage[] = records.map((rec) => {
    if (rec.image) {
      media[rec.id] = rec.image;
    }
    return {
      id: rec.id,
      roomId: rec.roomId,
      senderId: rec.senderId,
      senderName: rec.senderName,
      isMine: rec.senderId === currentUid,
      text: rec.text,
      hasImage: rec.hasImage,
      imageName: rec.imageName,
      edited: rec.edited,
      ownerReaction: rec.ownerReaction,
      memberReaction: rec.memberReaction,
      replyTo: rec.replyTo,
      timestamp: rec.timestamp,
    };
  });
  messages.sort((a, b) => a.timestamp - b.timestamp);
  return {messages, media};
}

export async function saveCachedMessage(
  roomId: string,
  message: ChatMessage,
  imageDataUrl?: string
): Promise<CachedMessageMeta | null> {
  const db = await openDB();
  if (!db) return null;

  const savedAt = Date.now();
  const signature = computeMessageSignature(message);
  const key = `${roomId}:${message.id}`;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MESSAGES_STORE, 'readwrite');
      const store = tx.objectStore(MESSAGES_STORE);
      const existingReq = store.get(key);

      existingReq.onsuccess = () => {
        const existing = existingReq.result as CachedMessageRecord | undefined;
        const resolvedImage = imageDataUrl ?? existing?.image;
        const record: CachedMessageRecord = {
          key,
          roomId,
          id: message.id,
          senderId: message.senderId,
          senderName: message.senderName,
          text: message.text,
          hasImage: message.hasImage,
          image: resolvedImage,
          imageName: message.imageName,
          edited: message.edited,
          ownerReaction: message.ownerReaction,
          memberReaction: message.memberReaction,
          replyTo: message.replyTo,
          timestamp: message.timestamp,
          savedAt,
          signature,
        };
        store.put(record);
        resolve({
          savedAt,
          hasImageData: Boolean(resolvedImage),
          signature,
        });
      };
      existingReq.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCachedRoomMembers(roomId: string): Promise<RoomMemberInfo[]> {
  const records = await readAllByRoom<CachedMemberRecord>(MEMBERS_STORE, roomId);
  return records.map(({key: _key, roomId: _roomId, savedAt: _savedAt, ...member}) => member);
}

export async function saveCachedRoomMembers(
  roomId: string,
  members: RoomMemberInfo[]
): Promise<void> {
  if (members.length === 0) return;
  const db = await openDB();
  if (!db) return;

  const savedAt = Date.now();
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(MEMBERS_STORE, 'readwrite');
      const store = tx.objectStore(MEMBERS_STORE);
      for (const member of members) {
        const record: CachedMemberRecord = {
          ...member,
          key: `${roomId}:${member.userId}`,
          roomId,
          savedAt,
        };
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function hasCachedRoomData(roomId: string): Promise<boolean> {
  const [meta, members] = await Promise.all([
    getCachedMessageMeta(roomId),
    loadCachedRoomMembers(roomId),
  ]);
  return meta.size > 0 || members.length > 0;
}

function getCacheBucketForUrl(url: URL): string | null {
  if (url.hostname === 'fonts.googleapis.com') {
    return 'google-fonts-cache';
  }
  if (url.hostname === 'fonts.gstatic.com') {
    return 'gstatic-fonts-cache';
  }
  if (url.origin !== window.location.origin) {
    return null;
  }
  if (url.pathname.startsWith('/__') || url.pathname.startsWith('/api/')) {
    return null;
  }
  if (url.pathname === '/' || url.pathname.endsWith('.html')) {
    return 'app-pages-cache';
  }
  if (/\.(js|mjs|css|json|webmanifest)$/i.test(url.pathname)) {
    return 'app-assets-cache';
  }
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?|gif)$/i.test(url.pathname)) {
    return 'app-images-cache';
  }
  return 'app-assets-cache';
}

function collectAppUrlsToCache(): string[] {
  const urls = new Set<string>();
  const origin = window.location.origin;

  const addIfSafe = (raw?: string | null) => {
    if (!raw) return;
    try {
      const parsed = new URL(raw, origin);
      if (!parsed.protocol.startsWith('http')) return;
      if (getCacheBucketForUrl(parsed)) {
        urls.add(parsed.href);
      }
    } catch {
      // Ignore malformed URLs
    }
  };

  addIfSafe('/');
  addIfSafe('/icon.svg');
  addIfSafe('/apple-touch-icon.png');
  addIfSafe('/pwa-192x192.png');
  addIfSafe('/pwa-512x512.png');
  addIfSafe('/pwa-maskable-512x512.png');
  addIfSafe('/manifest.webmanifest');

  document.querySelectorAll('script[src]').forEach((el) => {
    addIfSafe((el as HTMLScriptElement).src);
  });
  document
    .querySelectorAll(
      'link[rel="stylesheet"], link[rel="modulepreload"], link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]'
    )
    .forEach((el) => {
      addIfSafe((el as HTMLLinkElement).href);
    });

  if (typeof performance !== 'undefined' && performance.getEntriesByType) {
    const entries = performance.getEntriesByType('resource');
    for (const entry of entries) {
      addIfSafe(entry.name);
    }
  }

  return Array.from(urls);
}

function scheduleIdle(fn: () => void, timeoutMs = 3000): number {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    return window.setTimeout(() => {
      win.requestIdleCallback?.(fn, {timeout: timeoutMs});
    }, STEP_APP_CACHE_DELAY_MS);
  }
  return window.setTimeout(fn, STEP_APP_CACHE_DELAY_MS);
}

async function cacheSingleAsset(href: string): Promise<void> {
  if (!navigator.onLine) return;
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return;
  }
  const bucketName = getCacheBucketForUrl(parsed);
  if (!bucketName) return;

  try {
    const cache = await window.caches.open(bucketName);
    const existing = await cache.match(href);
    if (existing) return;

    const isCrossOrigin = parsed.origin !== window.location.origin;
    const response = await fetch(href, {
      mode: isCrossOrigin ? 'cors' : 'same-origin',
      credentials: 'same-origin',
    });
    if (response.ok || response.type === 'opaque') {
      await cache.put(href, response);
    }
  } catch {
    // Ignore transient network failures; will retry on a later session
  }
}

/**
 * Progressively downloads app shell & static feature assets into Cache Storage
 * well after the initial online load, one asset at a time during idle moments.
 */
export function startGradualAppCache(): void {
  if (gradualCacheStarted) return;
  if (typeof window === 'undefined' || !('caches' in window)) return;
  gradualCacheStarted = true;

  let cancelled = false;
  let queue: string[] = [];
  let cursor = 0;

  const processNext = () => {
    if (cancelled) return;
    if (!navigator.onLine) {
      window.addEventListener('online', () => {
        if (!cancelled && cursor < queue.length) {
          scheduleIdle(processNext);
        }
      }, {once: true});
      return;
    }

    if (cursor >= queue.length) {
      // One quiet pass for any late-loaded assets (e.g., fonts or avatars discovered after unlock)
      const fresh = collectAppUrlsToCache().filter((u) => !queue.includes(u));
      if (fresh.length === 0) return;
      queue = queue.concat(fresh);
    }

    const nextUrl = queue[cursor++];
    void cacheSingleAsset(nextUrl).finally(() => {
      if (!cancelled) {
        scheduleIdle(processNext);
      }
    });
  };

  window.setTimeout(() => {
    queue = collectAppUrlsToCache();
    scheduleIdle(processNext);
  }, INITIAL_APP_CACHE_DELAY_MS);

  window.addEventListener('pagehide', () => {
    cancelled = true;
  }, {once: true});
}
