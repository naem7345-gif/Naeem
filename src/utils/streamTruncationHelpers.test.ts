import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isKnownPreviewStreamUrl,
  isTruncatedFullStreamMetadata,
  evaluatePrematureStreamEnd,
  buildWarmPrefetchUrl,
  computeCandidateFailoverSeekTime,
} from './streamTruncationHelpers';

test('isKnownPreviewStreamUrl identifies 30s preview CDNs and excludes full-track streams', () => {
  assert.equal(
    isKnownPreviewStreamUrl('https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624'),
    true
  );
  assert.equal(
    isKnownPreviewStreamUrl('/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2Fabc.mp3'),
    true
  );
  assert.equal(
    isKnownPreviewStreamUrl('https://audio-ssl.itunes.apple.com/itunes-assets/test.m4a'),
    true
  );
  assert.equal(isKnownPreviewStreamUrl('/api/spotify/stream/sc?scId=1927691099'), false);
  assert.equal(
    isKnownPreviewStreamUrl('https://aac.saavncdn.com/430/5c5ea5cc00e3bff45616013226f376fe_320.mp4'),
    false
  );
});

test('isTruncatedFullStreamMetadata flags 10s/29s truncated full streams but allows genuine 30s previews and normal full songs', () => {
  // SoundCloud fMP4 truncated to 10s or 29s for a 208s track -> flagged!
  assert.equal(
    isTruncatedFullStreamMetadata(10, 208, '/api/spotify/stream/sc?scId=553197411'),
    true
  );
  assert.equal(
    isTruncatedFullStreamMetadata(29, 208, '/api/spotify/stream/sc?scId=553197411'),
    true
  );
  // Half-fetched 90s stream on a 260s (4:20) track -> flagged immediately!
  assert.equal(
    isTruncatedFullStreamMetadata(90, 260, '/api/spotify/stream/gd?source=joox&id=abc'),
    true
  );
  // Full 205s track (and 180s on a 200s track) -> valid!
  assert.equal(
    isTruncatedFullStreamMetadata(205, 208, '/api/spotify/stream/sc?scId=553197411'),
    false
  );
  assert.equal(
    isTruncatedFullStreamMetadata(180, 200, '/api/spotify/stream/gd?source=netease&id=xyz'),
    false
  );
  // Official Spotify 30s preview -> NOT flagged as broken full stream
  assert.equal(
    isTruncatedFullStreamMetadata(29, 200, 'https://p.scdn.co/mp3-preview/51c08d92815cce4'),
    false
  );
  // Short intro/interlude track (< 60s expected) -> valid
  assert.equal(
    isTruncatedFullStreamMetadata(35, 38, '/api/spotify/stream/sc?scId=999'),
    false
  );
});

test('evaluatePrematureStreamEnd catches mid-file cutoffs and half-fetched full tracks while letting normal endings advance', () => {
  // Mid-file TCP cut (ended at 92s out of 208s reported duration)
  assert.equal(
    evaluatePrematureStreamEnd({
      currentTimeSec: 92,
      audioDurationSec: 208,
      expectedDurationSec: 208,
      activeUrl: '/api/spotify/stream/sc?scId=303783505',
    }),
    'recover-premature-end'
  );

  // Half-fetched stream where audio.duration shrank to 100s on a 220s full track
  assert.equal(
    evaluatePrematureStreamEnd({
      currentTimeSec: 100,
      audioDurationSec: 100,
      expectedDurationSec: 220,
      activeUrl: 'https://aac.saavncdn.com/track_320.mp4',
    }),
    'recover-premature-end'
  );

  // Normal end of a full track (207s / 208s)
  assert.equal(
    evaluatePrematureStreamEnd({
      currentTimeSec: 207,
      audioDurationSec: 208,
      expectedDurationSec: 208,
      activeUrl: '/api/spotify/stream/sc?scId=303783505',
    }),
    'normal-end'
  );

  // Normal end of a genuine 30s preview clip (29.8s / 30s) -> must advance cleanly, not loop
  assert.equal(
    evaluatePrematureStreamEnd({
      currentTimeSec: 29.8,
      audioDurationSec: 30,
      expectedDurationSec: 200,
      activeUrl: 'https://p.scdn.co/mp3-preview/51c08d92815cce4',
    }),
    'normal-end'
  );
});

test('buildWarmPrefetchUrl appends warm=1 for SoundCloud and GD Studio streams without Range header to avoid HTTP cache poisoning', () => {
  assert.deepEqual(buildWarmPrefetchUrl('/api/spotify/stream/sc?scId=1927691099'), {
    url: '/api/spotify/stream/sc?scId=1927691099&warm=1',
    useRangeHeader: false,
  });
  assert.deepEqual(buildWarmPrefetchUrl('/api/spotify/stream/gd?source=joox&id=abc123'), {
    url: '/api/spotify/stream/gd?source=joox&id=abc123&warm=1',
    useRangeHeader: false,
  });
  assert.deepEqual(
    buildWarmPrefetchUrl('/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3'),
    {
      url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3',
      useRangeHeader: true,
    }
  );
});

test('computeCandidateFailoverSeekTime starts from 0:00 for fresh starts, early failovers, and preview streams', () => {
  // Fresh start or early failover (< 25s) -> always start cleanly from 0:00
  assert.equal(computeCandidateFailoverSeekTime(0, '/api/spotify/stream/sc?scId=123'), 0);
  assert.equal(computeCandidateFailoverSeekTime(19.4, '/api/spotify/stream/sc?scId=123'), 0);
  assert.equal(computeCandidateFailoverSeekTime(24.9, 'https://aac.saavncdn.com/track_320.mp4'), 0);

  // Promoting a 30s preview stream must ALWAYS start from 0:00 even if previous stream was deep in the track
  assert.equal(
    computeCandidateFailoverSeekTime(88.5, 'https://p.scdn.co/mp3-preview/51c08d92815cce4'),
    0
  );
  assert.equal(
    computeCandidateFailoverSeekTime(
      75,
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2Fabc.mp3'
    ),
    0
  );
  assert.equal(
    computeCandidateFailoverSeekTime(60, 'https://audio-ssl.itunes.apple.com/itunes-assets/a.m4a'),
    0
  );

  // Genuine deep mid-song failover (>= 25s) to another full-track stream resumes at floor(savedTimeSec)
  assert.equal(computeCandidateFailoverSeekTime(25, '/api/spotify/stream/sc?scId=456'), 25);
  assert.equal(computeCandidateFailoverSeekTime(94.8, 'https://aac.saavncdn.com/track_320.mp4'), 94);
});

