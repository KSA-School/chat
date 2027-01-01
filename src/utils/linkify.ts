export interface TextSegment {
  type: 'text' | 'link';
  value: string;
  href?: string;
  host?: string;
}

const URL_REGEX =
  /((?:https?:\/\/|www\.)[^\s<>"{}|\\^`]+|(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+(?:[a-zA-Z]{2,24})(?:\/[^\s<>"{}|\\^`]*)?)/gi;

const TRAILING_PUNCT_REGEX = /[.,!?;:'"\]}>]+$/;

function trimTrailingPunctuation(raw: string): {core: string; trailing: string} {
  let core = raw;
  let trailing = '';

  // Trim standard trailing sentence punctuation
  while (core.length > 0) {
    const match = core.match(TRAILING_PUNCT_REGEX);
    if (match) {
      trailing = match[0] + trailing;
      core = core.slice(0, -match[0].length);
      continue;
    }
    // Keep balanced parentheses inside URLs (e.g. Wikipedia links)
    if (core.endsWith(')')) {
      const openCount = (core.match(/\(/g) || []).length;
      const closeCount = (core.match(/\)/g) || []).length;
      if (closeCount > openCount) {
        trailing = ')' + trailing;
        core = core.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return {core, trailing};
}

function normalizeSafeUrl(rawCore: string): {href: string; host: string} | null {
  if (!rawCore || rawCore.length < 4) return null;

  // Avoid accidentally linkifying email addresses or numbers
  if (rawCore.includes('@') && !/^https?:\/\//i.test(rawCore)) {
    return null;
  }

  const hasProtocol = /^https?:\/\//i.test(rawCore);
  const candidate = hasProtocol ? rawCore : `https://${rawCore}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    // Guard against invalid bare domains like "foo.123"
    const tld = parsed.hostname.split('.').pop() || '';
    if (!/^[a-zA-Z]{2,24}$/.test(tld)) {
      return null;
    }

    return {
      href: parsed.href,
      host: parsed.hostname.replace(/^www\./i, ''),
    };
  } catch {
    return null;
  }
}

export function splitTextWithLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  if (!text) return segments;

  URL_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = URL_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawMatch = match[0];

    // Skip if preceded directly by '@' or an alphanumeric/protocol character (e.g. email local part or unsupported scheme)
    const prevChar = start > 0 ? text[start - 1] : '';
    const prefix = text.slice(Math.max(0, start - 14), start).toLowerCase();
    if (
      prevChar === '@' ||
      prefix.endsWith('javascript:') ||
      prefix.endsWith('vbscript:') ||
      prefix.endsWith('data:')
    ) {
      continue;
    }

    const {core, trailing} = trimTrailingPunctuation(rawMatch);
    const safe = normalizeSafeUrl(core);
    if (!safe) continue;

    if (start > lastIndex) {
      segments.push({type: 'text', value: text.slice(lastIndex, start)});
    }

    segments.push({
      type: 'link',
      value: core,
      href: safe.href,
      host: safe.host,
    });

    if (trailing) {
      segments.push({type: 'text', value: trailing});
    }

    lastIndex = start + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({type: 'text', value: text.slice(lastIndex)});
  }

  return segments.length > 0 ? segments : [{type: 'text', value: text}];
}

export function getFirstLink(segments: TextSegment[]): {href: string; host: string} | null {
  for (const seg of segments) {
    if (seg.type === 'link' && seg.href && seg.host) {
      return {href: seg.href, host: seg.host};
    }
  }
  return null;
}
