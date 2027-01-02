import { hasWeeklyRecurrence, occursInWeek, validWeekKey } from '../src/calendar-occurrences.mjs';
import { isCommitment, isoWeek, monday, plusDays } from '../src/calendar-agenda.mjs';

// First new week after the Jan 2 rollout. Reopening a backup later must not
// extend old series into intervening weeks. Calendar series remain unbounded.
export const BOARD_CUTOFF = '2027-W01';
const copyable = ['fixed', 'flex', 'once'];
const boardRow = row => !row.deadline_kind && !isCommitment(row) && !row.subscription_id
  && !row.external_date && !['calendar-view', 'ics-import', 'ics-subscription'].includes(row.source);

export function previousWeek(key) {
  if (!validWeekKey(key)) return null;
  const jan4 = new Date(Number(key.slice(0, 4)), 0, 4);
  const start = plusDays(monday(jan4), (Number(key.slice(-2)) - 1) * 7);
  return isoWeek(start) === key ? isoWeek(plusDays(start, -7)) : null;
}

function putScratch(db, user, kind, week, key, payload) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO workspace_scratch(user_id,kind,week_key,entity_key,payload_json,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?)`).run(user, kind, week, key, JSON.stringify({ ...payload, entity_key:key }), now, now);
}

export function boardEnabled(db, user) {
  return !!db.prepare("SELECT 1 FROM workspace_scratch WHERE user_id=? AND kind='board-mode' AND week_key='settings' AND entity_key='independent'").get(user);
}

// Invoked inside a transaction. Keep the original IDs, earlier exclusions,
// prior end dates and all dated one-offs. No series is deleted.
export function enableBoard(db, user) {
  const rows = db.prepare(`SELECT * FROM calendar_events WHERE user_id=?
    AND (repeat_rule='weekly' OR week_key IS NULL OR week_key='')
    AND (ends_before_week IS NULL OR ends_before_week='' OR ends_before_week>?)`).all(user, BOARD_CUTOFF);
  const bound = db.prepare('UPDATE calendar_events SET ends_before_week=? WHERE id=? AND user_id=?');
  for (const row of rows) {
    if (boardRow(row) && hasWeeklyRecurrence(row)) bound.run(BOARD_CUTOFF, row.id, user);
  }
  if (!boardEnabled(db, user)) putScratch(db, user, 'board-mode', 'settings', 'independent', { cutoff:BOARD_CUTOFF });
}

function preview(db, user, week, previous) {
  const events = db.prepare(`SELECT * FROM calendar_events WHERE user_id=?
    AND (week_key IN (?,?) OR week_key IS NULL OR week_key='' OR repeat_rule='weekly')`)
    .all(user, week, previous).filter(boardRow);
  const rows = db.prepare(`SELECT * FROM workspace_scratch WHERE user_id=? AND week_key IN (?,?)
    AND kind IN ('board-week','fill')`).all(user, week, previous);
  const legacy = previous < BOARD_CUTOFF ? db.prepare("SELECT * FROM availability WHERE user_id=? AND kind='fixed'").all(user) : [];
  const initialized = rows.some(row => row.week_key === week) || events.some(row => occursInWeek(row, week))
    || (week < BOARD_CUTOFF && legacy.length > 0);
  const blocks = events.filter(row => copyable.includes(row.layer) && occursInWeek(row, previous));
  for (const row of legacy) blocks.push({ ...row, title: row.title || '固定事项', layer:'fixed', category:'class' });
  const fills = rows.filter(row => row.week_key === previous && row.kind === 'fill').flatMap(row => {
    try {
      const fill = JSON.parse(row.payload_json);
      return copyable.includes(fill.layer) && Number.isInteger(fill.day) && Number.isInteger(fill.minute) ? [fill] : [];
    } catch { return []; }
  });
  const counts = Object.fromEntries(copyable.map(layer => [layer, {
    events: blocks.filter(row => row.layer === layer).length,
    fills: fills.filter(row => row.layer === layer).length,
  }]));
  return { initialized, counts, blocks, fills };
}

export function registerBoardWeeks(app, db, auth) {
  const activate = db.transaction(user => {
    if (!boardEnabled(db, user)) enableBoard(db, user);
  });
  app.post('/api/board/open', auth, (req, res) => {
    activate.immediate(req.user.id);
    res.json({ cutoff: BOARD_CUTOFF });
  });

  app.get('/api/board/weeks/:week', auth, (req, res) => {
    const { week } = req.params;
    const previous = previousWeek(week);
    if (!previous) return res.status(400).json({ error:'无效周次' });
    const { initialized, counts } = preview(db, req.user.id, week, previous);
    res.json({ week, previous, initialized, counts });
  });

  const create = db.transaction((user, week, previous, layers) => {
    if (!boardEnabled(db, user)) enableBoard(db, user);
    const { initialized, blocks, fills } = preview(db, user, week, previous);
    if (initialized) return null;
    const insert = db.prepare(`INSERT INTO calendar_events
      (user_id, title, day, start_minute, end_minute, category, description, layer, week_key, source, all_day)
      VALUES(?,?,?,?,?,?,?,?,?,'board',?)`);
    let copied = 0, painted = 0;
    for (const row of blocks) {
      if (!layers.includes(row.layer)) continue;
      insert.run(user, row.title, row.day, row.start_minute, row.end_minute,
        row.category || 'other', row.description || '', row.layer, week, row.all_day || 0);
      copied++;
    }
    for (const { layer, day, minute, cat } of fills) {
      if (!layers.includes(layer)) continue;
      const key = [week, layer, day, minute].join('-');
      putScratch(db, user, 'fill', week, key, { key, weekKey:week, layer, day, minute, cat });
      painted++;
    }
    putScratch(db, user, 'board-week', week, 'created', { layers, previous, copied, painted });
    return { week, copied, painted };
  });
  app.post('/api/board/weeks/:week', auth, (req, res) => {
    const { week } = req.params;
    const previous = previousWeek(week);
    const { layers } = req.body || {};
    if (!previous || !Array.isArray(layers) || layers.some(layer => !copyable.includes(layer))
      || new Set(layers).size !== layers.length) return res.status(400).json({ error:'无效周次或图层' });
    const result = create.immediate(req.user.id, week, previous, layers);
    if (!result) return res.status(409).json({ error:'本周已有安排，未覆盖或重复复制。' });
    res.status(201).json(result);
  });
}
