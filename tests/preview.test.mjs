import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

test('private preview is isolated from production and external contributions', () => {
  const file = readFileSync(new URL('../.github/workflows/preview.yml', import.meta.url), 'utf8');
  assert.match(file, /group: private-route-preview/);
  assert.match(file, /REV: [0-9a-f]{40}\n/);
  assert.match(file, /github.event.repository.visibility == 'public'/);
  assert.match(file, /github.ref == 'refs\/heads\/main'/);
  assert.match(file, /runs-on: ubuntu-24.04/);
  assert.doesNotMatch(file, /pull_request|wrangler|upload-artifact|rate-snapshots|collector publish/);
  assert.doesNotMatch(file.split('- name: Verify combined')[0], /AWS_ACCESS|R2_BUCKET/);
  assert.match(file, /collector.preview_routes fetch/);
  assert.match(file, /collector.preview_routes validate/);
});
