// The Node major the app is tested on is the one it ships with. The image sat on
// Node 20 for months after its end of life while every CI job ran 22, so neither
// the missing security fixes nor half of the server's throughput showed anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const imageMajors = [...read('Dockerfile').matchAll(/^FROM node:(\d+)/gm)].map((m) => m[1]);

test('every stage of the image uses one Node major', () => {
  assert.ok(imageMajors.length >= 3, 'the Dockerfile stages were not found');
  assert.equal(new Set(imageMajors).size, 1, `stages disagree: ${imageMajors.join(', ')}`);
});

for (const file of ['ci.yml', 'e2e.yml', 'e2e-full.yml', 'visual-baselines.yml']) {
  test(`${file} tests on the Node major the image ships`, () => {
    const majors = [...read(`.github/workflows/${file}`).matchAll(/node-version:\s*['"]?(\d+)/g)].map((m) => m[1]);
    assert.ok(majors.length > 0, 'no node-version found');
    assert.deepEqual([...new Set(majors)], [imageMajors[0]]);
  });
}
