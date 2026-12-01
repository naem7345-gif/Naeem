import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSearchTitle,
  normalizeComparableText,
  extractArtistNames,
  evaluateAudioCandidateMatch,
  normalizeRemoteStreamUrl,
  scoreAudioCandidate,
  dedupeStreamUrls,
  dedupePlayableUrls,
  isNonAudioMediaUrl,
  isPreviewStreamUrl,
  isValidAudioBuffer,
  scoreStreamDurationMatch,
} from './streamHelpers';

test('cleanSearchTitle removes movie and feature parentheticals cleanly and decodes entities', () => {
  assert.equal(cleanSearchTitle('Kesariya (From "Brahmastra")'), 'Kesariya');
  assert.equal(cleanSearchTitle('Raanjhan (From &quot;Do Patti&quot;)'), 'Raanjhan');
  assert.equal(cleanSearchTitle('Hong Kong (feat. Special Guest) [Explicit]'), 'Hong Kong');
  assert.equal(cleanSearchTitle('Tum Hi Ho'), 'Tum Hi Ho');
});

test('normalizeComparableText strips Latin diacritics while keeping non-Latin scripts intact', () => {
  assert.equal(normalizeComparableText('NO BATIDÃO'), 'no batidao');
  assert.equal(normalizeComparableText('ROSÉ & Bruno Mars'), 'rose bruno mars');
  assert.equal(normalizeComparableText('Señorita'), 'senorita');
  assert.equal(normalizeComparableText('季候風'), '季候風');
  assert.equal(normalizeComparableText('तुम ही हो'), 'तुम ही हो');
});

test('extractArtistNames splits multi-artist credits BEFORE stripping punctuation', () => {
  assert.deepEqual(extractArtistNames('Arijit Singh, Mithoon'), ['arijit singh', 'mithoon']);
  assert.deepEqual(extractArtistNames('Lady Gaga, Bruno Mars'), ['lady gaga', 'bruno mars']);
  assert.deepEqual(extractArtistNames('ROSÉ & Bruno Mars'), ['rose', 'bruno mars']);
  assert.deepEqual(extractArtistNames('ZXKAI, slxughter'), ['zxkai', 'slxughter']);
});

test('evaluateAudioCandidateMatch rejects fake Saavn cover bands and wrong-artist same-title collisions', () => {
  // Real-world failure cases that previously played wrong songs:
  const fakeDieWithASmile = evaluateAudioCandidateMatch(
    'Die With A Smile',
    'Sunset Roses',
    'Die With A Smile',
    'Lady Gaga, Bruno Mars'
  );
  assert.equal(fakeDieWithASmile.artistMatched, false);
  assert.equal(fakeDieWithASmile.isReliableMatch, false);
  assert.ok(fakeDieWithASmile.score < 20);

  const fakeSapphire = evaluateAudioCandidateMatch(
    'Sapphire',
    'Sound Tower',
    'Sapphire',
    'Ed Sheeran'
  );
  assert.equal(fakeSapphire.artistMatched, false);
  assert.equal(fakeSapphire.isReliableMatch, false);
  assert.ok(fakeSapphire.score < 0);

  const fakePianoBatidao = evaluateAudioCandidateMatch(
    'NO BATIDÃO (Piano &amp; Strings Version)',
    "Dario D'aversa",
    'NO BATIDÃO',
    'ZXKAI, slxughter'
  );
  assert.equal(fakePianoBatidao.artistMatched, false);
  assert.equal(fakePianoBatidao.hasUnrequestedNoise, true);
  assert.equal(fakePianoBatidao.isReliableMatch, false);

  const wrongLover = evaluateAudioCandidateMatch(
    'Lover',
    'Taylor Swift',
    'Lover',
    'Diljit Dosanjh'
  );
  assert.equal(wrongLover.artistMatched, false);
  assert.equal(wrongLover.isReliableMatch, false);

  const wrongBlue = evaluateAudioCandidateMatch(
    'Blue',
    'A.R. Rahman',
    'blue',
    'yung kai'
  );
  assert.equal(wrongBlue.artistMatched, false);
  assert.equal(wrongBlue.isReliableMatch, false);
});

test('evaluateAudioCandidateMatch accepts genuine multi-artist, diacritic, and SoundCloud "Artist - Title" matches', () => {
  const realBatidaoSc = evaluateAudioCandidateMatch(
    'ZXKAI, slxughter - NO BATIDÃO',
    'DJ FLUX',
    'NO BATIDÃO',
    'ZXKAI, slxughter'
  );
  assert.equal(realBatidaoSc.titleMatched, true);
  assert.equal(realBatidaoSc.artistMatched, true);
  assert.equal(realBatidaoSc.hasUnrequestedNoise, false);
  assert.equal(realBatidaoSc.isReliableMatch, true);
  assert.ok(realBatidaoSc.score >= 150);

  const realDieWithASmileSc = evaluateAudioCandidateMatch(
    'Die With A Smile - Lady Gaga & Bruno Mars',
    'DJ FLUX',
    'Die With A Smile',
    'Lady Gaga, Bruno Mars'
  );
  assert.equal(realDieWithASmileSc.titleMatched, true);
  assert.equal(realDieWithASmileSc.artistMatched, true);
  assert.equal(realDieWithASmileSc.hasUnrequestedNoise, false);
  assert.equal(realDieWithASmileSc.isReliableMatch, true);

  const realRaanjhan = evaluateAudioCandidateMatch(
    'Raanjhan (From &quot;Do Patti&quot;)',
    'Parampara Tandon, Sachet-Parampara, Kausar Munir',
    'Raanjhan (From "Do Patti")',
    'Sachet-Parampara, Parampara Tandon, Kausar Munir'
  );
  assert.equal(realRaanjhan.artistMatched, true);
  assert.equal(realRaanjhan.isReliableMatch, true);
});

test('evaluateAudioCandidateMatch rejects unrequested mashups/remixes/covers while honoring explicitly requested versions', () => {
  const mashup = evaluateAudioCandidateMatch(
    'Sahiba X Ten (Jasleen Royal X Fred Again) (Mehul Kukreja Edit)',
    'MEHUL KUKREJA',
    'Sahiba',
    'Jasleen Royal, Stebin Ben'
  );
  assert.equal(mashup.hasUnrequestedNoise, true);
  assert.equal(mashup.isReliableMatch, false);

  const crossMashup = evaluateAudioCandidateMatch(
    'BLINDING LIGHTS x FLASHING LIGHTS',
    'The Weeknd, Kanye West',
    'Blinding Lights',
    'The Weeknd'
  );
  assert.equal(crossMashup.hasUnrequestedNoise, true);
  assert.equal(crossMashup.isReliableMatch, false);

  const acapella = evaluateAudioCandidateMatch(
    'blue - yung kai (Acapella / Vocals Only)',
    'Fati',
    'blue',
    'yung kai'
  );
  assert.equal(acapella.hasUnrequestedNoise, true);
  assert.equal(acapella.isReliableMatch, false);

  const desiMix = evaluateAudioCandidateMatch(
    'Sapphire (Desi Mix) DJ Nick Dhillon ft Ed Sheeran & Arijit Singh Latest Punjabi Songs Mix 2025',
    'Rahul Anand',
    'Sapphire',
    'Ed Sheeran'
  );
  assert.equal(desiMix.hasUnrequestedNoise, true);
  assert.equal(desiMix.isReliableMatch, false);

  const unreleased = evaluateAudioCandidateMatch(
    'Alex Warren - ORDINARY (unreleased)',
    'Luke Hall',
    'Ordinary',
    'Alex Warren'
  );
  assert.equal(unreleased.hasUnrequestedNoise, true);
  assert.equal(unreleased.isReliableMatch, false);

  const fanVersion = evaluateAudioCandidateMatch(
    'Timeless - Playboi Carti X The Weeknd (Elias Version) (With OG Outro Adlibs)',
    'burger',
    'Timeless (feat Playboi Carti)',
    'The Weeknd, Playboi Carti'
  );
  assert.equal(fanVersion.hasUnrequestedNoise, true);
  assert.equal(fanVersion.isReliableMatch, false);

  const underscoreCover = evaluateAudioCandidateMatch(
    'Espresso_by_Sabrina_Carpenter__cover_(48k).mp3',
    'DOPAMINE',
    'Espresso',
    'Sabrina Carpenter'
  );
  assert.equal(underscoreCover.hasUnrequestedNoise, true);
  assert.equal(underscoreCover.isReliableMatch, false);

  const christmasSpecial = evaluateAudioCandidateMatch(
    'ROSÉ & Bruno Mars - APT. (Louebeatz Christmas Special)',
    'Louebeatz',
    'APT.',
    'ROSÉ, Bruno Mars'
  );
  assert.equal(christmasSpecial.hasUnrequestedNoise, true);
  assert.equal(christmasSpecial.isReliableMatch, false);

  const scPreview = evaluateAudioCandidateMatch(
    'Ordinary - Alex Warren (Preview)',
    'VMEDIA',
    'Ordinary',
    'Alex Warren'
  );
  assert.equal(scPreview.hasUnrequestedNoise, true);
  assert.equal(scPreview.isReliableMatch, false);

  const requestedSlowed = evaluateAudioCandidateMatch(
    'SLAVA FUNK! - Slowed',
    'MVSTERIOUS, Hxmr',
    'SLAVA FUNK! - Slowed',
    'MVSTERIOUS, Hxmr, yngastrobeatz.'
  );
  assert.equal(requestedSlowed.hasUnrequestedNoise, false);
  assert.equal(requestedSlowed.isReliableMatch, true);

  const tinySubstring = evaluateAudioCandidateMatch(
    'Night',
    'Some Artist',
    'The Night We Met',
    'Lord Huron'
  );
  assert.equal(tinySubstring.titleMatched, false);
  assert.equal(tinySubstring.isReliableMatch, false);
});

test('scoreAudioCandidate ranks exact track+artist matches above remixes/karaoke and supports Unicode', () => {
  const exact = scoreAudioCandidate(
    'Tum Hi Ho',
    'Arijit Singh, Mithoon',
    'Tum Hi Ho',
    'Arijit Singh, Mithoon'
  );
  const karaoke = scoreAudioCandidate(
    'Tum Hi Ho (Karaoke Version)',
    'Karaoke Stars',
    'Tum Hi Ho',
    'Arijit Singh, Mithoon'
  );
  const cleanedMatch = scoreAudioCandidate(
    'Gehra Hua',
    'Shashwat Sachdev, Arijit Singh',
    'Gehra Hua (From "Dhurandhar")',
    'Shashwat Sachdev, Arijit Singh'
  );
  const unicodeMatch = scoreAudioCandidate('季候風', 'Faye Wong', '季候風', 'Faye Wong');

  assert.ok(exact > 150);
  assert.ok(cleanedMatch >= 150);
  assert.ok(karaoke < 0);
  assert.ok(unicodeMatch > 150);
});

test('normalizeRemoteStreamUrl converts relative headphonix /api/track paths to absolute /api/v1 URLs', () => {
  assert.equal(
    normalizeRemoteStreamUrl('/api/track/trk-aRZbUYD7/stream'),
    'https://headphonix2.vercel.app/api/v1/track/trk-aRZbUYD7/stream'
  );
  assert.equal(
    normalizeRemoteStreamUrl('https://aac.saavncdn.com/430/test_320.mp4'),
    'https://aac.saavncdn.com/430/test_320.mp4'
  );
  assert.equal(normalizeRemoteStreamUrl(''), null);
});

test('dedupeStreamUrls and dedupePlayableUrls preserve priority order and remove duplicates', () => {
  assert.deepEqual(
    dedupeStreamUrls([
      null,
      '/api/track/relative',
      'https://aac.saavncdn.com/1.mp4',
      'https://p.scdn.co/mp3-preview/abc',
      'https://aac.saavncdn.com/1.mp4',
      '',
    ]),
    ['https://aac.saavncdn.com/1.mp4', 'https://p.scdn.co/mp3-preview/abc']
  );

  assert.deepEqual(
    dedupePlayableUrls([
      '/api/track/relative',
      '/api/spotify/stream/sc?scId=123',
      'https://aac.saavncdn.com/1.mp4',
      '/api/spotify/stream/sc?scId=123',
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3',
    ]),
    [
      '/api/spotify/stream/sc?scId=123',
      'https://aac.saavncdn.com/1.mp4',
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3',
    ]
  );
});

test('isNonAudioMediaUrl, isPreviewStreamUrl, and isValidAudioBuffer validate stream types cleanly', () => {
  assert.equal(
    isNonAudioMediaUrl('https://video-ssl.itunes.apple.com/itunes-assets/Video126/v4/test.m4v'),
    true
  );
  assert.equal(isNonAudioMediaUrl('https://aac.saavncdn.com/430/test_320.mp4'), false);
  assert.equal(
    isPreviewStreamUrl('https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/a.m4a'),
    true
  );
  assert.equal(isPreviewStreamUrl('https://cdnt-preview.dzcdn.net/api/1/1/a/b/c.mp3'), true);
  assert.equal(isPreviewStreamUrl('https://p.scdn.co/mp3-preview/abc'), true);
  assert.equal(isPreviewStreamUrl('/api/spotify/stream/sc?scId=99'), false);

  const m3u8Fake = new TextEncoder().encode('#EXTM3U\n#EXT-X-VERSION:3\n' + 'a'.repeat(9000));
  const htmlFake = new TextEncoder().encode('<!DOCTYPE html><html>' + 'x'.repeat(9000));
  const validMp4 = new Uint8Array(12000);
  validMp4.set([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70], 0);
  assert.equal(isValidAudioBuffer(m3u8Fake), false);
  assert.equal(isValidAudioBuffer(htmlFake), false);
  assert.equal(isValidAudioBuffer(new Uint8Array(100)), false);
  assert.equal(isValidAudioBuffer(validMp4), true);
});

test('scoreStreamDurationMatch penalizes 30s previews, runaway loops, and short clips while rewarding accurate matches', () => {
  assert.ok(scoreStreamDurationMatch(205, 207) >= 50);
  assert.ok(scoreStreamDurationMatch(30, 207) <= -200);
  assert.ok(scoreStreamDurationMatch(672, 252) <= -200);
  assert.ok(scoreStreamDurationMatch(3600, 200) <= -200);
  assert.ok(scoreStreamDurationMatch(69, 170) <= -100);
});
