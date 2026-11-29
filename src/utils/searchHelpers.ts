const PHONK_ALIAS_REGEX =
  /(फंक|फ़ंक|फोंक|फ़ोंक|फोंग|\bfonk\b|\bfank\b|\bfonk\s+playlist\b)/i;

const PODCAST_SEARCH_REGEX =
  /(पॉडकास्ट|पोडकास्ट|भगवद\s*गीता|गीता\s*(सार|उपदेश|पॉडकास्ट)|महाभारत\s*(कथा|पॉडकास्ट)|चाणक्य\s*नीति|\b(podcast|podcasts|audiobook|audiobooks|ted\s+talk|tedx|huberman|sadhguru|raj\s+shamani|ranveer|allahbadia|beerbiceps|joe\s+rogan|trs\s+clips?|lex\s+fridman|nikhil\s+kamath|sandeep\s+maheshwari|horror\s+story|crime\s+podcast|hindi\s+kahani\s+podcast)\b)/i;

export function isPhonkAliasQuery(query: string): boolean {
  return PHONK_ALIAS_REGEX.test(query.trim());
}

export function isPodcastSearchQuery(query: string): boolean {
  return PODCAST_SEARCH_REGEX.test(query.trim());
}

export function stripCollectionKeywords(query: string): string {
  return query
    .replace(/(प्लेलिस्ट|एल्बम|पॉडकास्ट)/g, ' ')
    .replace(/\b(playlist|playlists|album|albums|mix|mixes|radio)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandLocalizedSearchQueries(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (isPhonkAliasQuery(trimmed)) {
    const mapped = trimmed
      .replace(/(फंक|फ़ंक|फोंक|फ़ोंक|फोंग|\bfonk\b|\bfank\b)/gi, 'phonk')
      .replace(/प्लेलिस्ट/g, 'playlist')
      .replace(/सॉन्ग|गाना|गाने/g, 'songs')
      .replace(/\s+/g, ' ')
      .trim();

    const out = ['phonk', 'brazilian phonk'];
    if (mapped && mapped.toLowerCase() !== 'phonk') {
      out.unshift(mapped);
    }
    if (trimmed.toLowerCase() !== mapped.toLowerCase()) {
      out.push(trimmed);
    }
    return Array.from(new Set(out));
  }

  return [trimmed];
}
