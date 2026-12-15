import { htmlToText } from '@/services/chapters';

import { parseLength } from './archive';

export interface FeedEpisode {
  guid: string;
  title: string;
  url: string;
  mimeType?: string;
  durationSec?: number;
  year?: number;
  artworkUrl?: string;
}

export interface Feed {
  /** HTML oder Text. */
  description: string;
  /** Wie im Feed, also meist neueste zuerst. */
  episodes: FeedEpisode[];
}

const unwrap = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

function tag(xml: string, name: string): string {
  return unwrap(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] ?? '');
}

function attribute(xml: string, name: string, attr: string): string {
  const el = new RegExp(`<${name}\\s[^>]*>`, 'i').exec(xml)?.[0] ?? '';
  const m = new RegExp(`\\s${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(el);
  return htmlToText(m?.[1] ?? m?.[2] ?? '');
}

/** Podcast-Feed (RSS 2.0) ohne XML-Bibliothek: Es werden nur wenige Felder gebraucht. Folgen ohne Audiodatei fallen weg. */
export function parseFeed(xml: string): Feed {
  const first = xml.search(/<item[\s>]/i);
  const head = first < 0 ? xml : xml.slice(0, first);
  const episodes: FeedEpisode[] = [];
  for (const [, item] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const url = attribute(item, 'enclosure', 'url');
    const mimeType = attribute(item, 'enclosure', 'type');
    if (!/^https?:\/\//i.test(url) || mimeType.startsWith('video/')) continue;
    episodes.push({
      guid: htmlToText(tag(item, 'guid')) || url,
      title: htmlToText(tag(item, 'title')) || 'Ohne Titel',
      url,
      mimeType: mimeType || undefined,
      durationSec: parseLength(tag(item, 'itunes:duration')),
      year: new Date(tag(item, 'pubDate')).getFullYear() || undefined,
      artworkUrl: attribute(item, 'itunes:image', 'href') || undefined,
    });
  }
  return { description: tag(head, 'description') || tag(head, 'itunes:summary'), episodes };
}
