import { test, expect } from '@playwright/test';
import { GET } from '@/app/api/v1/openapi.json/route';
import { V1_OPERATIONS } from '@/lib/api/v1Operations';

// Every public operation has a stable name and a group, and every event is an
// OpenAPI 3.1 webhook (#4320). Browserless: the route handler is called directly.
test('each operation of the public spec carries its operationId and tag, and each event is a webhook', async () => {
  const spec = await (await GET(new Request('http://localhost/api/v1/openapi.json', { headers: { host: 'localhost' } }))).json();
  const documented = Object.entries(spec.paths as Record<string, Record<string, { operationId?: string; tags?: string[] }>>).flatMap(([path, item]) =>
    Object.entries(item).map(([method, op]) => ({ key: `${method.toUpperCase()} ${path}`, op })),
  );
  expect(documented.map((d) => d.key).sort()).toEqual(Object.keys(V1_OPERATIONS).sort());
  for (const { key, op } of documented) {
    expect(op.operationId, key).toBe(V1_OPERATIONS[key].id);
    expect(op.tags, key).toEqual([V1_OPERATIONS[key].tag]);
  }
  const ids = documented.map((d) => d.op.operationId);
  expect(new Set(ids).size).toBe(ids.length);

  expect(Object.keys(spec.webhooks)).toEqual(Object.keys(spec['x-webhooks'].payloads));
  const stage = spec.webhooks['pipeline.stage_change@1'].post.requestBody.content['application/json'].schema;
  expect(stage.properties.event).toEqual({ const: 'pipeline.stage_change' });
  expect(stage.properties.data).toEqual(spec['x-webhooks'].payloads['pipeline.stage_change@1'].schema);
});
