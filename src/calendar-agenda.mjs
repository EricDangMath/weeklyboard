import { occursInWeek } from './calendar-occurrences.mjs';
import { hasDueTime } from './deadline-layout.mjs';
import { localDateKey } from './mood-data.mjs';

export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const groups = {
  class: { label: '学校课程', color: '#3477bc' },
  sport: { label: '课外活动', color: '#248575' },
  meeting: { label: '会议', color: '#8260b2' },
  other: { label: '个人日程', color: '#b47629' },
  deadline: { label: '作业与考试', color: '#c54b48' },
};

const pad = n => String(n).padStart(2, '0');
export const clock = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
export const dayIndex = date => (date.getDay() + 6) % 7;
export const plusDays = (date, step) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + step);
export const monday = date => plusDays(date, -dayIndex(date));
export const dateFromKey = key => new Date(key + 'T12:00:00');
export function shiftMonth(date, step) {
  const last = new Date(date.getFullYear(), date.getMonth() + step + 1, 0);
  return new Date(last.getFullYear(), last.getMonth(), Math.min(last.getDate(), date.getDate()));
}
export function monthGrid(date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const start = monday(first);
  return Array.from({ length: Math.ceil((dayIndex(first) + last.getDate()) / 7) * 7 }, (_, i) => plusDays(start, i));
}

export function isoWeek(date) {
  const thursday = plusDays(monday(date), 3);
  const year = thursday.getFullYear();
  const days = (Date.UTC(year, thursday.getMonth(), thursday.getDate()) - Date.UTC(year, 0, 1)) / 86400000;
  return year + '-W' + pad(Math.floor(days / 7) + 1);
}

// 'calendar' is also the default source for manually scheduled board blocks.
// Only include records with calendar provenance, never a whole board layer.
export function isCommitment(row) {
  return !row.deadline_kind && !row.task_id && Boolean(
    row.source === 'calendar-view' || row.subscription_id || row.external_date ||
    row.source === 'ics-import' || row.source === 'ics-subscription'
  );
}

function eventGroup(row) {
  if (row.category === 'class' || row.category === 'meeting') return row.category;
  return ['sport', 'leisure'].includes(row.category) ? 'sport' : 'other';
}

export function buildAgenda(events, deadlines, dates, hidden = [], search = '') {
  const query = search.trim().toLocaleLowerCase();
  const result = new Map(dates.map(date => [localDateKey(date), []]));
  const weeks = new Map(dates.map(date => [isoWeek(date), monday(date)]));
  const visible = (group, row) => !hidden.includes(group)
    && (!query || [row.title, row.text, row.course, row.description].some(v => v?.toLocaleLowerCase().includes(query)));
  for (const row of events) {
    if (!isCommitment(row)) continue;
    const group = eventGroup(row);
    if (!visible(group, row)) continue;
    const index = weekdays.indexOf(row.day);
    if (index < 0) continue;
    const item = { id: 'event-' + row.id, row, group, title: row.title,
      minute: row.all_day ? -1 : row.start_minute, end: row.end_minute,
      time: row.all_day ? '全天' : clock(row.start_minute) + '–' + clock(row.end_minute) };
    for (const [week, start] of weeks) {
      if (!occursInWeek(row, week)) continue;
      const key = localDateKey(plusDays(start, index));
      if (row.external_date && !row.week_key && !row.repeat_rule && row.external_date !== key) continue;
      result.get(key)?.push(item);
    }
  }
  // Imported deadline events already have a corresponding /calendar/deadlines
  // item. Use that item once so completion and precise due times stay in sync.
  for (const row of deadlines) {
    if (!visible('deadline', row)) continue;
    const timed = hasDueTime(row);
    const index = weekdays.indexOf(row.day);
    const key = row.date || (weeks.has(row.weekKey) && index >= 0 && localDateKey(plusDays(weeks.get(row.weekKey), index)));
    result.get(key)?.push({ id: 'due-' + row.id, group: 'deadline', title: row.text, row,
      minute: timed ? row.due_minute : -1, time: timed ? clock(row.due_minute) + ' 截止' : '当日截止' });
  }
  for (const items of result.values()) items.sort((a, b) => a.minute - b.minute || a.title.localeCompare(b.title));
  return result;
}

export function monthSummary(items) {
  const classes = items.filter(item => item.group === 'class' && item.minute >= 0);
  let rows = items;
  if (classes.length > 1) {
    const first = classes[0];
    const end = Math.max(...classes.map(item => item.end));
    rows = items.flatMap(item => {
      if (item === first) return [{ ...item, id: 'school', summary: true,
        title: '校内 · ' + classes.length + ' 节课', time: clock(first.minute) + '–' + clock(end) }];
      return item.group === 'class' && item.minute >= 0 ? [] : [item];
    });
  }
  // Keep deadlines visible even on a crowded school day.
  return [...rows.filter(item => item.group === 'deadline'), ...rows.filter(item => item.group !== 'deadline')];
}
