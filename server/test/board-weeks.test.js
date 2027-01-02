import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { previousWeek } from '../board-weeks.js';
import { occursInWeek } from '../../src/calendar-occurrences.mjs';

test('previous ISO week works across 52- and 53-week years', () => {
  assert.equal(previousWeek('2027-W01'), '2026-W53');
  assert.equal(previousWeek('2026-W01'), '2025-W52');
  assert.equal(previousWeek('2025-W53'), null);
  assert.equal(previousWeek('2027-W00'), null);
});

test('new boards are independent, account-scoped, non-destructive and restorable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wb-weeks-'));
  const child = spawn(process.execPath, [resolve('server/index.js')], { env: { ...process.env,
    PORT:'0', DB_FILE:join(dir, 'test.sqlite'), DEBUG_MODE:'true', JWT_SECRET:randomBytes(32).toString('hex') } });
  const exit = once(child, 'exit');
  try {
    const port = await new Promise((ok, fail) => {
      const timeout = setTimeout(() => fail(Error('server timeout')), 20000);
      child.stdout.on('data', chunk => {
        const m = chunk.toString().match(/listening (\d+)/);
        if (m) { clearTimeout(timeout); ok(m[1]); }
      });
      child.once('exit', () => { clearTimeout(timeout); fail(Error('server exit')); });
    });
    const base = 'http://127.0.0.1:' + port + '/api';
    const { token } = await (await fetch(base + '/auth/debug')).json();
    async function call(path, body, status = 200, method = body ? 'POST' : 'GET', auth = token) {
      const res = await fetch(base + path, { method, headers: { Authorization:'Bearer ' + auth, 'Content-Type':'application/json' }, body:JSON.stringify(body) });
      const data = await res.json();
      assert.equal(res.status, status, path + ': ' + data.error);
      return data;
    }
    const path = '/board/weeks/2027-W01', api = '/calendar/events';
    const add = changes => call(api, { title:'旧课表', layer:'fixed', week_key:'2026-W50',
      day:'周三', start_minute:510, end_minute:585, repeat:true, ...changes }, 201);
    const old = await add({});
    const cal = await add({ source:'calendar-view', title:'日历课表' });
    const plan = await add({ title:'计划', layer:'flex', week_key:'2026-W53', repeat:false });
    await add({ title:'限本周', layer:'once', week_key:'2026-W53', repeat:false });
    await add({ title:'实际', layer:'actual', week_key:'2026-W53', repeat:false });
    await call('/workspace/scratch', { kind:'fill', week_key:'2026-W53', entity_key:'slot',
      payload:{ layer:'flex', day:0, minute:680, cat:'work' } }, 200, 'PUT');
    await call('/board/open', {});
    const events = await call('/calendar');
    const original = events.find(row => row.id === old.id);
    assert.equal(occursInWeek(original, '2026-W53'), true);
    assert.equal(occursInWeek(original, '2027-W01'), false);
    assert.equal(occursInWeek(events.find(row => row.id === cal.id), '2027-W22'), true);
    const preview = await call(path);
    assert.equal(preview.initialized, false);
    assert.deepEqual(preview.counts, { fixed:{events:1,fills:0}, flex:{events:1,fills:1}, once:{events:1,fills:0} });
    await call(path, { layers:['calendar'] }, 400);
    await call(path, { layers:['actual'] }, 400);
    await call(api, { ...plan, repeat:true }, 400);
    const result = await call(path, { layers:['flex','fixed'] }, 201);
    assert.equal(result.copied, 2);
    assert.equal(result.painted, 1);
    await call(path, { layers:['flex'] }, 409);
    await call(path, { layers:[] }, 409);
    const copies = (await call('/calendar')).filter(row => row.week_key === '2027-W01');
    assert.equal(copies.length, 2);
    const copy = copies.find(row => row.layer === 'fixed');
    assert.notEqual(copy.id, old.id);
    assert.equal(copy.repeat_rule, null);
    assert.equal(occursInWeek(copy, '2027-W02'), false);
    await call(api + '/' + copy.id, {title:'独立副本'}, 200, 'PATCH');
    assert.equal((await call('/calendar')).find(row => row.id === old.id).title, '旧课表');
    const empty = '/board/weeks/2027-W02';
    await call(empty, { layers:[] }, 201);
    const backup = await call('/backup');
    await call('/backup/restore', { backup });
    assert.equal((await call(empty)).initialized, true);
    assert.equal((await call('/calendar')).find(row => row.id === old.id).ends_before_week,'2027-W01');
    const other = await call('/auth/register', { email:'other@example.com', password:'example-strong-test-only' }, 201);
    const isolated = await call(path, undefined, 200, 'GET', other.token);
    assert.equal(isolated.initialized, false);
    assert.equal(isolated.counts.flex.events, 0);
  } finally {
    child.kill();
    await exit;
    await rm(dir, { recursive:true, force:true });
  }
});
