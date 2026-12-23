import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const file = readFileSync(new URL('../.github/workflows/route-survey.yml', import.meta.url), 'utf8');

test('storage credentials confined to presigning the private discovery object', () => {
  assert.deepEqual([...file.matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m=>m[1]).sort(),
    ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','COLLECTOR_APP_CLIENT_ID','COLLECTOR_APP_PRIVATE_KEY','R2_BUCKET','R2_ENDPOINT_URL']);
  const survey = file.split('- name: Survey candidate')[1];
  assert.doesNotMatch(survey, /secrets\.|AWS_ACCESS|R2_BUCKET/);
  assert.match(file, /Key="private\/route-discovery\/index-v1.json.gz"/);
  assert.match(file, /IfNoneMatch/);
  assert.match(file, /IfMatch/);
  assert.match(file, /check.content != data/);
  assert.doesNotMatch(file, /collector publish|wrangler|upload-artifact|rate-snapshots|pull_request|self-hosted|actions\/cache/i);
  assert.match(file, /group: independent-route-survey/);
  assert.match(file, /permissions:\s+contents: read/);
  assert.match(file, /REV: [0-9a-f]{40}\n/);
  assert.match(file, /python -m collector\.route_lab --batch/);
  assert.match(file, /github\.event\.repository\.visibility == 'public'/);
  assert.match(file, /github\.ref == 'refs\/heads\/main'/);
  assert.match(file, /runs-on: ubuntu-24\.04/);
});

test('accelerated sweep is manual, serialized and cannot initialize an empty index', () => {
  assert.match(file, /sweep:\s+type: boolean[^]*?default: false/);
  assert.match(file, /max-parallel: 1/);
  assert.match(file, /fromJSON\(inputs.sweep && .*\|\| '\[0\]'/);
  assert.match(file, /REQUIRE_INDEX/);
  assert.match(file, /rate-checks\.yml\/runs\?status=in_progress/);
  assert.match(file, /--sweep/);
});
