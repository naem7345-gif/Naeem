import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPhonkAliasQuery,
  isPodcastSearchQuery,
  expandLocalizedSearchQueries,
  stripCollectionKeywords,
} from './searchHelpers';

test('isPhonkAliasQuery detects Hindi transliterations and phonetic misspellings for Phonk', () => {
  assert.equal(isPhonkAliasQuery('फंक'), true);
  assert.equal(isPhonkAliasQuery('फ़ंक प्लेलिस्ट'), true);
  assert.equal(isPhonkAliasQuery('fank'), true);
  assert.equal(isPhonkAliasQuery('fonk'), true);
  assert.equal(isPhonkAliasQuery('Arijit Singh'), false);
});

test('expandLocalizedSearchQueries maps Hindi फंक queries to phonk and brazilian phonk', () => {
  const expanded = expandLocalizedSearchQueries('फंक');
  assert.ok(expanded.includes('phonk'));
  assert.ok(expanded.includes('brazilian phonk'));
  assert.deepEqual(expandLocalizedSearchQueries('Tum Hi Ho'), ['Tum Hi Ho']);
});

test('isPodcastSearchQuery matches podcast creators/queries without hijacking music titles', () => {
  assert.equal(isPodcastSearchQuery('ranveer allahbadia'), true);
  assert.equal(isPodcastSearchQuery('Joe Rogan'), true);
  assert.equal(isPodcastSearchQuery('पॉडकास्ट'), true);
  assert.equal(isPodcastSearchQuery('भगवद गीता'), true);
  assert.equal(isPodcastSearchQuery('Tum Hi Ho'), false);
  assert.equal(isPodcastSearchQuery('Love Story'), false);
  assert.equal(isPodcastSearchQuery('Kahani Suno'), false);
});

test('stripCollectionKeywords removes playlist and mix modifiers to extract single song seed', () => {
  assert.equal(stripCollectionKeywords('arijit singh playlist'), 'arijit singh');
  assert.equal(stripCollectionKeywords('फंक प्लेलिस्ट'), 'फंक');
});
