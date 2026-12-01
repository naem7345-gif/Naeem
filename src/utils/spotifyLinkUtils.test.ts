import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpotifyLink,
  isSafeSpotifyThumbnailUrl,
  formatSpotifyEntityLabel,
  isSpotifyEmbeddableTrack,
  buildTrackSpotifyEmbedUrl,
} from './spotifyLinkUtils';

test('parseSpotifyLink unwraps official Spotify oEmbed URLs (raw and percent-encoded)', () => {
  const rawOembed =
    'https://open.spotify.com/oembed?url=https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b';
  const parsed = parseSpotifyLink(rawOembed);
  assert.deepEqual(parsed, {
    type: 'track',
    id: '0VjIjW4GlUZAMYd2vXMi3b',
    canonicalUrl: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b',
    oembedApiUrl:
      'https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F0VjIjW4GlUZAMYd2vXMi3b',
    embedUrl:
      'https://open.spotify.com/embed/track/0VjIjW4GlUZAMYd2vXMi3b?utm_source=oembed&theme=0',
  });

  const encodedOembed =
    'https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Falbum%2F4yP0hdKOZPNshxUOjY0cZj';
  const parsedAlbum = parseSpotifyLink(encodedOembed);
  assert.equal(parsedAlbum?.type, 'album');
  assert.equal(parsedAlbum?.id, '4yP0hdKOZPNshxUOjY0cZj');
});

test('parseSpotifyLink handles standard, intl, embed, bare host, and URI formats', () => {
  assert.equal(
    parseSpotifyLink('https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b?si=9b12f3a')?.id,
    '0VjIjW4GlUZAMYd2vXMi3b'
  );
  assert.equal(
    parseSpotifyLink('https://open.spotify.com/intl-en/track/0VjIjW4GlUZAMYd2vXMi3b')?.type,
    'track'
  );
  assert.equal(
    parseSpotifyLink('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M?utm_source=oembed')?.type,
    'playlist'
  );
  assert.equal(
    parseSpotifyLink('open.spotify.com/artist/1Xyo4u8uXC1ZmMpatF05PJ')?.id,
    '1Xyo4u8uXC1ZmMpatF05PJ'
  );
  assert.equal(
    parseSpotifyLink('spotify:episode:512ojhOuo1ktJprKbVcKyQ')?.type,
    'episode'
  );
  assert.equal(
    parseSpotifyLink('https://open.spotify.com/user/spotify/playlist/37i9dQZF1DXcBWIGoYBM5M')?.id,
    '37i9dQZF1DXcBWIGoYBM5M'
  );
});

test('parseSpotifyLink rejects non-Spotify hosts, SSRF targets, malicious payloads, and plain queries', () => {
  assert.equal(parseSpotifyLink('Blinding Lights'), null);
  assert.equal(parseSpotifyLink(''), null);
  assert.equal(parseSpotifyLink('http://127.0.0.1/track/0VjIjW4GlUZAMYd2vXMi3b'), null);
  assert.equal(parseSpotifyLink('https://evil.com/track/0VjIjW4GlUZAMYd2vXMi3b'), null);
  assert.equal(
    parseSpotifyLink('https://open.spotify.com.evil.com/track/0VjIjW4GlUZAMYd2vXMi3b'),
    null
  );
  assert.equal(
    parseSpotifyLink('https://open.spotify.com/oembed?url=http://169.254.169.254/latest/meta-data/'),
    null
  );
  assert.equal(parseSpotifyLink('javascript:alert(1)'), null);
  assert.equal(parseSpotifyLink('https://open.spotify.com/track/../../etc/passwd'), null);
  assert.equal(parseSpotifyLink('https://open.spotify.com/track/short'), null);
});

test('isSafeSpotifyThumbnailUrl only permits HTTPS Spotify CDN image hosts', () => {
  assert.equal(
    isSafeSpotifyThumbnailUrl(
      'https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e028863bc11d2aa12b54f5aeb36'
    ),
    true
  );
  assert.equal(
    isSafeSpotifyThumbnailUrl('https://i.scdn.co/image/ab67616d0000b2738863bc11d2aa12b54f5aeb36'),
    true
  );
  assert.equal(isSafeSpotifyThumbnailUrl('http://i.scdn.co/image/abc'), false);
  assert.equal(isSafeSpotifyThumbnailUrl('javascript:alert(1)'), false);
  assert.equal(isSafeSpotifyThumbnailUrl('https://evil.com/scdn.co/img.jpg'), false);
  assert.equal(isSafeSpotifyThumbnailUrl(null), false);
});

test('formatSpotifyEntityLabel returns readable human labels', () => {
  assert.equal(formatSpotifyEntityLabel('track'), 'Track');
  assert.equal(formatSpotifyEntityLabel('playlist'), 'Playlist');
  assert.equal(formatSpotifyEntityLabel('episode'), 'Podcast Episode');
});

test('buildTrackSpotifyEmbedUrl generates official generator embed URLs for valid Spotify tracks and episodes', () => {
  assert.equal(
    isSpotifyEmbeddableTrack({ id: '0VjIjW4GlUZAMYd2vXMi3b', quality: 'Spotify Audio' }),
    true
  );
  assert.equal(
    buildTrackSpotifyEmbedUrl({ id: '0VjIjW4GlUZAMYd2vXMi3b', quality: 'Spotify Audio' }),
    'https://open.spotify.com/embed/track/0VjIjW4GlUZAMYd2vXMi3b?utm_source=generator'
  );
  assert.equal(
    buildTrackSpotifyEmbedUrl({
      id: '512ojhOuo1ktJprKbVcKyQ',
      quality: 'Spotify Podcast',
    }),
    'https://open.spotify.com/embed/episode/512ojhOuo1ktJprKbVcKyQ?utm_source=generator'
  );
  assert.equal(
    buildTrackSpotifyEmbedUrl({
      id: '512ojhOuo1ktJprKbVcKyQ',
      streamUrl: '/api/audio/512ojhOuo1ktJprKbVcKyQ?type=episode',
    }),
    'https://open.spotify.com/embed/episode/512ojhOuo1ktJprKbVcKyQ?utm_source=generator'
  );
});

test('buildTrackSpotifyEmbedUrl rejects local files, short non-Spotify IDs, and unsafe characters', () => {
  assert.equal(
    isSpotifyEmbeddableTrack({ id: '0VjIjW4GlUZAMYd2vXMi3b', quality: 'Local File' }),
    false
  );
  assert.equal(
    buildTrackSpotifyEmbedUrl({ id: 'local-1710000000000-abc', quality: 'Local File' }),
    null
  );
  assert.equal(buildTrackSpotifyEmbedUrl({ id: 'saavn1234', quality: '320kbps' }), null);
  assert.equal(buildTrackSpotifyEmbedUrl({ id: '../../evil/0VjIjW4GlUZAMYd2vXMi3b' }), null);
  assert.equal(buildTrackSpotifyEmbedUrl({ id: '0VjIjW4GlUZAMYd2vXMi3b?foo=bar' }), null);
  assert.equal(buildTrackSpotifyEmbedUrl(null), null);
});
