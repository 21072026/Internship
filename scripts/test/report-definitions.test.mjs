// The report picker offers what the organization's product has (#4326).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableReports, REPORT_DEFINITIONS } from '../../src/lib/reports/definitions.ts';
import { verticalCapabilities } from '../../src/lib/verticals.ts';

test('INTERNSHIP lists every report, MARKETING none about mentors, cohorts or placements', () => {
  assert.deepEqual(availableReports(verticalCapabilities('INTERNSHIP')).map((d) => d.key), REPORT_DEFINITIONS.map((d) => d.key));
  const marketing = availableReports(verticalCapabilities('MARKETING'));
  assert.ok(marketing.length > 0);
  for (const key of ['cohort-comparison', 'mentor-workload', 'placement-outcomes', 'weekly-report-compliance']) {
    assert.ok(!marketing.some((d) => d.key === key), key);
  }
});
