import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nodeApiUrl, nodeUrl } from '../shared/nodes.ts';

describe('node API urls', () => {
  it('keeps the local demo on each node port', () => {
    assert.equal(nodeUrl(3001), 'http://127.0.0.1:3001');
    assert.equal(nodeApiUrl(3002), 'http://127.0.0.1:3002');
    assert.equal(nodeApiUrl(3003, ''), 'http://127.0.0.1:3003');
  });

  it('uses one public origin when a proxy prefix is set', () => {
    assert.equal(nodeApiUrl(3001, '/nodes'), '/nodes/3001');
    assert.equal(nodeApiUrl(3002, '/nodes/'), '/nodes/3002');
    assert.equal(nodeApiUrl(3003, '/nodes'), '/nodes/3003');
  });
});
