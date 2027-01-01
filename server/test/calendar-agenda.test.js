import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgenda, dateFromKey, isoWeek, monthGrid, monthSummary, shiftMonth } from '../../src/calendar-agenda.mjs';
import { localDateKey } from '../../src/mood-data.mjs';

const day = dateFromKey('2027-01-01');
const days = monthGrid(day);
const row = { id: 1, title: '音乐', day: '周五', category: 'class', source: 'calendar-view',
  week_key: '2026-W53', layer: 'fixed', start_minute: 540, end_minute: 600 };
const agenda = (events, deadlines = [], ...args) => buildAgenda(events, deadlines, days, ...args);

test('local month navigation uses ISO weeks at New Year and clamps shorter months', () => {
  assert.equal(isoWeek(day), '2026-W53');
  assert.equal(localDateKey(days[0]), '2026-12-28');
  assert.equal(localDateKey(days.at(-1)), '2027-01-31');
  assert.equal(localDateKey(shiftMonth(dateFromKey('2028-01-31'), 1)), '2028-02-29');
});

test('calendar shows imports and calendar events but never board plans, time logs or task blocks', () => {
  const events = [row, ...['fixed', 'once', 'flex', 'actual'].map(layer => ({ ...row, source: 'calendar', layer })),
    { ...row, task_id: 9 }, { ...row, id: 2, source: 'ics-import' },
    { ...row, id: 3, source: 'calendar', external_date: '2027-01-01', subscription_id: null },
    { ...row, id: 4, source: 'ics-subscription', subscription_id: 6 }];
  assert.deepEqual(agenda(events).get('2027-01-01').map(item => item.row.id), [1, 2, 3, 4]);
  assert.equal(agenda(events, [], ['class']).get('2027-01-01').length, 0);
});

test('school summaries keep the full agenda and exact deadline time, with no duplicate reminder', () => {
  const events = [row, { ...row, id: 2, title: '化学', start_minute: 630, end_minute: 700 },
    { ...row, id: 3, deadline_kind: 'hw' }];
  const due = { id: 'due-3', date: '2027-01-01', text: '报告', kind: 'hw', due_minute: 1439 };
  const items = agenda(events, [due]).get(due.date);
  const summary = monthSummary(items);
  assert.equal(summary.length, 2);
  assert.equal(summary[0].time, '23:59 截止');
  assert.equal(summary[1].time, '09:00–11:40');
  assert.equal(items.length, 3);
  assert.deepEqual(agenda(events, [due], [], '化学').get(due.date).map(item => item.title), ['化学']);
  assert.equal(agenda([], [{ ...due, due_minute: 0 }]).get(due.date)[0].time, '00:00 截止');
});

test('the same recurrence boundaries apply in Calendar as on the weekly board', () => {
  const recurring = { ...row, repeat_rule: 'weekly', starts_on_week: '2027-W01',
    ends_before_week: '2027-W04', excluded_weeks: '["2027-W02"]' };
  const index = agenda([recurring, { ...row, id: 2, week_key: '2027-W02', title: '例外' }]);
  assert.deepEqual([...index].filter(([, items]) => items.length).map(([key, items]) => [key, items[0].title]),
    [['2027-01-08', '音乐'], ['2027-01-15', '例外'], ['2027-01-22', '音乐']]);
});
