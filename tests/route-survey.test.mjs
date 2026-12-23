import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const file = readFileSync(new URL('../.github/workflows/route-survey.yml', import.meta.url), 'utf8');

test('survey has no publishing credentials or live workflow concurrency', () => {
  assert.deepEqual([...file.matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]).sort(),
    ['COLLECTOR_APP_CLIENT_ID','COLLECTOR_APP_PRIVATE_KEY']);
  assert.doesNotMatch(file, /collector publish|wrangler|AWS_ACCESS|R2_BUCKET|upload-artifact|rate-snapshots|pull_request|self-hosted|actions\/cache/i);
  assert.match(file, /group: independent-route-survey/);
  assert.match(file, /permissions:\s+contents: read/);
  assert.match(file, /REV: [0-9a-f]{40}\n/);
  assert.match(file, /python -m collector\.route_lab --batch/);
  assert.match(file, /github\.event\.repository\.visibility == 'public'/);
  assert.match(file, /github\.ref == 'refs\/heads\/main'/);
  assert.match(file, /runs-on: ubuntu-24\.04/);
});
