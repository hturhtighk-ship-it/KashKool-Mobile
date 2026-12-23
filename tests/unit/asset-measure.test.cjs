'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizedByteLength } = require('../../scripts/measure-assets.cjs');

test('asset measurements normalize Windows CRLF to canonical LF', () => {
  assert.equal(normalizedByteLength('first\r\nsecond\r\n'), Buffer.byteLength('first\nsecond\n'));
});

test('asset measurements normalize legacy bare carriage returns', () => {
  assert.equal(normalizedByteLength('first\rsecond\r'), Buffer.byteLength('first\nsecond\n'));
});

test('asset measurements count UTF-8 bytes, not JavaScript characters', () => {
  const content = 'مذاكرة';
  assert.equal(normalizedByteLength(content), Buffer.byteLength(content, 'utf8'));
});
