import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cleanLyricLookupQuery,
  parseLrcTimestamp,
  parsePlainLyrics,
  parseSyncedLrc,
  selectBestLrclibMatch,
} from './lyricsHelpers';

describe('cleanLyricLookupQuery', () => {
  it('strips Bollywood soundtrack suffixes, featured credits, and brackets', () => {
    const res = cleanLyricLookupQuery(
      'Gehra Hua (From "Dhurandhar") [Official Video]',
      'Shashwat Sachdev, Arijit Singh, Irshad Kamil'
    );
    assert.equal(res.cleanTitle, 'Gehra Hua');
    assert.equal(res.primaryArtist, 'Shashwat Sachdev');

    const res2 = cleanLyricLookupQuery(
      'Aaj Se Teri - Vocals Only (feat. Amit Trivedi)',
      'Arijit Singh & Amit Trivedi'
    );
    assert.equal(res2.cleanTitle, 'Aaj Se Teri');
    assert.equal(res2.primaryArtist, 'Arijit Singh');
  });
});

describe('parseLrcTimestamp & parseSyncedLrc', () => {
  it('parses standard LRC timestamps accurately', () => {
    assert.equal(parseLrcTimestamp('00:12.40'), 12.4);
    assert.equal(parseLrcTimestamp('1:05.250'), 65.25);
    assert.equal(parseLrcTimestamp('02:10'), 130);
    assert.equal(parseLrcTimestamp('invalid'), null);
    assert.equal(parseLrcTimestamp('01:75.00'), null);
  });

  it('parses multi-timestamp LRC lines, skips metadata headers, and sorts chronologically', () => {
    const lrc = [
      '[ar:Arijit Singh]',
      '[ti:Tum Hi Ho]',
      '[00:20.00][01:10.50] Kyunki tum hi ho',
      '[00:10.25] Hum tere bin ab reh nahi sakte',
      '[00:15.00] ',
    ].join('\n');

    const lines = parseSyncedLrc(lrc);
    assert.deepEqual(lines, [
      { timeSec: 10.25, text: 'Hum tere bin ab reh nahi sakte' },
      { timeSec: 20, text: 'Kyunki tum hi ho' },
      { timeSec: 70.5, text: 'Kyunki tum hi ho' },
    ]);
  });
});

describe('parsePlainLyrics', () => {
  it('cleans blank lines and skips LRC metadata tags', () => {
    const lines = parsePlainLyrics('[ti:Song]\n\nFirst line  here\n\nSecond line\n');
    assert.deepEqual(lines, ['First line here', 'Second line']);
  });
});

describe('selectBestLrclibMatch', () => {
  it('prefers synced lyrics with matching title, artist, and duration', () => {
    const best = selectBestLrclibMatch(
      [
        {
          id: 1,
          trackName: 'Tum Hi Ho',
          artistName: 'Arijit Singh',
          duration: 262,
          plainLyrics: 'Hum tere bin\nAb reh nahi sakte',
          syncedLyrics: null,
        },
        {
          id: 2,
          trackName: 'Tum Hi Ho',
          artistName: 'Arijit Singh',
          duration: 261,
          plainLyrics: 'Hum tere bin\nAb reh nahi sakte',
          syncedLyrics: '[00:10.00] Hum tere bin\n[00:14.00] Ab reh nahi sakte',
        },
      ],
      'Tum Hi Ho',
      'Arijit Singh, Mithoon',
      262
    );

    assert.equal(best?.id, 2);
  });

  it('handles swapped trackName/artistName records like phonk tracks on LRCLIB', () => {
    const best = selectBestLrclibMatch(
      [
        {
          id: 99,
          trackName: 'ZXKAI',
          artistName: 'NO BATIDÃO',
          duration: 118,
          syncedLyrics: '[00:08.00] No batidão\n[00:12.00] Vai descendo',
        },
      ],
      'NO BATIDÃO',
      'ZXKAI, slxughter',
      118
    );

    assert.equal(best?.id, 99);
  });

  it('rejects completely unrelated records', () => {
    const best = selectBestLrclibMatch(
      [
        {
          id: 55,
          trackName: 'Completely Different Track',
          artistName: 'Unknown Singer',
          duration: 200,
          syncedLyrics: '[00:05.00] Hello world',
        },
      ],
      'Tum Hi Ho',
      'Arijit Singh',
      262
    );
    assert.equal(best, null);
  });
});
