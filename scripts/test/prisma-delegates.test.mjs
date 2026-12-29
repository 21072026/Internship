// src/lib/prismaDelegates.ts against the real generated client. No database: a
// query that is never awaited is never sent, and the one that is awaited is
// answered by a middleware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma, PrismaClient } from '@prisma/client';
import { delegateName, FLUENT_OPERATIONS, pinDelegates } from '../../src/lib/prismaDelegates.ts';

const models = Object.values(Prisma.ModelName);
const newClient = () => new PrismaClient({ datasourceUrl: 'mysql://nobody:nothing@127.0.0.1:9/none' });

test('an unpinned client still rebuilds the operation on every read (when this fails, Prisma fixed it: drop pinDelegates)', () => {
  const client = newClient();
  assert.notEqual(client.user.findUnique, client.user.findUnique);
});

test('every fluent operation of every model is one stable function after pinning', () => {
  const client = newClient();
  pinDelegates(client, models);
  for (const model of models) {
    const delegate = client[delegateName(model)];
    assert.ok(delegate, `${model} is on the client`);
    for (const op of FLUENT_OPERATIONS) {
      assert.equal(typeof delegate[op], 'function', `${model}.${op}`);
      assert.equal(delegate[op], delegate[op], `${model}.${op} is stable`);
    }
  }
  // Two models never share one.
  assert.notEqual(client.user.findUnique, client.organization.findUnique);
});

test('a pinned operation sends its own model, action and arguments, and keeps the relation shortcut', async () => {
  const client = newClient();
  const seen = [];
  client.$use(async (params) => {
    seen.push([params.model, params.action, params.args]);
    return { id: params.args.where.id };
  });
  pinDelegates(client, models);

  const [a, b] = await Promise.all([
    client.user.findUnique({ where: { id: 'a' } }),
    client.user.findUnique({ where: { id: 'b' } }),
  ]);
  assert.deepEqual([a.id, b.id], ['a', 'b']);
  await client.organization.findFirst({ where: { id: 'o' } });
  assert.deepEqual(
    seen.map(([model, action, args]) => [model, action, args.where.id]),
    [['User', 'findUnique', 'a'], ['User', 'findUnique', 'b'], ['Organization', 'findFirst', 'o']],
  );
  assert.equal(typeof client.user.findUnique({ where: { id: 'a' } }).org, 'function');
});

test('a model name the client does not have is skipped', () => {
  assert.doesNotThrow(() => pinDelegates(newClient(), ['NoSuchModel']));
});
