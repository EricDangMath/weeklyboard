import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Columns3, PanelLeft, Plus, Search, Smile, X } from 'lucide-react';
import { MoodFace, MoodPalette, useCalendarMoods, useMoodDrag } from './CalendarMoods.jsx';
import { localDateKey, MOOD_BY_ID, moodTrend } from './mood-data.mjs';
import { buildAgenda, clock, dateFromKey, dayIndex, groups, monday, monthGrid, monthSummary, plusDays, shiftMonth, weekdays } from './calendar-agenda.mjs';
import './calendar-moods.css';
import './calendar-view.css';

const modes = { day: '日', week: '周', month: '月', year: '年' };
const shortDate = date => (date.getMonth() + 1) + '月' + date.getDate() + '日';
const monthName = date => date.getFullYear() + '年' + (date.getMonth() + 1) + '月';
const tint = group => ({ '--mark': groups[group].color });

function MiniMonth({ date, selected, today, agenda, choose }) {
  return <div className="wc-mini">
    {weekdays.map(day => <span key={day}>{day.slice(1)}</span>)}
    {monthGrid(date).map(day => {
      const key = localDateKey(day);
      return day.getMonth() !== date.getMonth() ? <i key={key} /> :
        <button key={key} data-date={key} aria-label={'选择 ' + key} aria-pressed={key === selected}
          aria-current={key === today ? 'date' : undefined} onClick={() => choose(day)}>
          {day.getDate()}{agenda.get(key)?.length > 0 && <i />}
        </button>;
    })}
  </div>;
}

function Entry({ item, open, compact = false }) {
  const due = item.group === 'deadline';
  const title = item.title;
  const label = (due ? (item.row.kind === 'exam' ? '考试' : '作业') : groups[item.group].label) + ' · ' + item.time + ' · ' + title;
  return <button className={'wc-entry' + (compact ? ' wc-chip' : '') + (due && item.row.completed ? ' wc-done' : '')}
    onClick={open} title={label} aria-label={label} style={tint(item.group)}>
    {due && (item.row.completed ? <Check size={13} /> : <Bell size={12} />)}
    <span>{title}</span>
    <time>{compact && item.minute >= 0 ? clock(item.minute) : item.time}</time>
  </button>;
}

function DayList({ date, agenda, open, add, filtered }) {
  const items = agenda.get(localDateKey(date)) || [];
  return <div className="wc-list">
    {items.map(item => <Entry key={item.id} item={item} open={() => open(date, item)} />)}
    {!items.length && <p>{filtered ? '无匹配日程' : '暂无日程'}</p>}
    <button className="wc-add-line" onClick={() => add(date)}><Plus size={15} />添加日程</button>
  </div>;
}

function MonthView({ days, agenda, selected, today, byDate, drag, choose, showDay, open, jump, checkIn, add }) {
  const grid = useRef(null);
  const [limit, setLimit] = useState(3);
  const rows = days.length / 7;
  useEffect(() => {
    if (!grid.current || !window.ResizeObserver) return;
    const observer = new ResizeObserver(([entry]) => {
      setLimit(Math.max(1, Math.floor((entry.contentRect.height / rows - 38) / 23)));
    });
    observer.observe(grid.current);
    return () => observer.disconnect();
  }, [rows]);
  return <div className="wc-month">
    <div className="wc-weekdays">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
    <div className="wc-grid" ref={grid} style={{ '--rows': rows }}>
      {days.map(date => {
        const key = localDateKey(date);
        const mood = byDate.get(key);
        const items = monthSummary(agenda.get(key) || []);
        const count = items.length > limit ? Math.max(1, limit - 1) : limit;
        return <section className={'wc-cell' + (key.slice(0, 7) !== selected.slice(0, 7) ? ' wc-outside' : '')}
          key={key} data-date={key} data-chosen={key === selected} onClick={() => choose(date)}
          onDoubleClick={e => { if (!e.target.closest('button')) add(date); }}>
          <div className="wc-date">
            <button className="wc-number" aria-current={key === today ? 'date' : undefined}
              aria-label={'查看 ' + key + ' 日程'} onClick={e => {
                e.stopPropagation();
                if (window.matchMedia('(max-width: 700px)').matches) choose(date);
                else showDay(date);
              }}>{date.getDate()}</button>
            <button className={'wc-face' + (mood ? ' has-mood' : '')} aria-label={'记录 ' + key + ' 的心情'}
              title={mood ? MOOD_BY_ID[mood]?.label : '记录心情'} onPointerDown={mood ? e => drag.start(e, mood, key) : undefined}
              onClick={e => { e.stopPropagation(); checkIn(date); }}>
              {mood ? <MoodFace id={mood} size={23} /> : <Smile size={15} />}
            </button>
            <button className="wc-jump" title="在周看板中打开" aria-label={'进入 ' + key + ' 所在周'}
              onClick={e => { e.stopPropagation(); jump(date); }}><ArrowUpRight size={15} /></button>
          </div>
          <div className="wc-chips" onClick={e => e.stopPropagation()}>
            {items.slice(0, count).map(item => <Entry key={item.id} item={item} compact open={() => open(date, item)} />)}
            {items.length > count && <button className="wc-more" onClick={() => showDay(date)}>还有 {items.length - count} 项</button>}
          </div>
          <div className="wc-dots">{items.slice(0, 4).map(item => <i key={item.id} style={tint(item.group)} />)}</div>
        </section>;
      })}
    </div>
  </div>;
}

function MoodPanel({ selected, today, moods, byDate, drag, choose, dismiss }) {
  const current = byDate.get(selected);
  const trend = moodTrend(moods.records, today);
  return <div className="wc-moods">
    <div className="wc-row"><strong>{shortDate(dateFromKey(selected))} · 心情</strong>
      <button aria-label="关闭心情" onClick={dismiss}><X size={17} /></button></div>
    <p>{moods.loading ? '正在读取…' : current ? '已记录：' + MOOD_BY_ID[current]?.label + ' · 再点一次取消' : '点选心情，或拖到月历上'}</p>
    <MoodPalette active={current} disabled={moods.disabled} onChoose={id => moods.change(selected, current === id ? null : id)} onPointerDown={drag.start} />
    <small role="status">{moods.status}</small>
    {moods.error && <div role="alert">{moods.error}<button onClick={moods.reload}>重新读取</button></div>}
    <div className="wc-row"><strong>心情趋势</strong><small>近 28 天 · {trend.recorded} 天</small></div>
    <div className="wc-trend">{trend.days.map(({ date, mood }) => <button key={date}
      title={date + ' · ' + (mood?.label || '未记录')} aria-label={date + ' ' + (mood?.label || '未记录')}
      disabled={moods.busy} onClick={() => choose(dateFromKey(date))}>
      {mood ? <MoodFace id={mood.id} size={22} /> : '·'}
    </button>)}</div>
    {trend.top.map(mood => <div key={mood.id} className="wc-row"><MoodFace id={mood.id} size={21} />{mood.label}<small>{mood.count} 天</small></div>)}
  </div>;
}

export default function CalendarView({ month: date, setMonth: choose, setWeekStart, close, events = [], deadlines = [],
  onOpenDeadline, onEvent, call, notify, modalOpen }) {
  const [mode, setMode] = useState('month');
  const [today, setToday] = useState(() => localDateKey(new Date()));
  const [hidden, setHidden] = useState([]);
  const [query, setQuery] = useState('');
  const [side, setSide] = useState(null);
  const [moodOpen, setMoodOpen] = useState(false);
  const selected = localDateKey(date);
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => plusDays(monday(date), i)), [date]);
  const days = useMemo(() => monthGrid(date), [date]);
  const year = date.getFullYear();
  const range = useMemo(() => mode === 'year'
    ? Array.from({ length: new Date(year, 1, 29).getMonth() === 1 ? 366 : 365 }, (_, i) => new Date(year, 0, i + 1))
    : days, [mode, year, days]);
  const agenda = useMemo(() => buildAgenda(events, deadlines, range, hidden, query), [events, deadlines, range, hidden, query]);
  const moods = useCalendarMoods({ call, month: date, today, notify });
  const byDate = new Map(moods.records.map(row => [row.date, row.mood]));
  const drag = useMoodDrag({ disabled: moods.disabled, onDrop: async (key, mood, fromDate) => {
    if (await moods.change(key, mood, fromDate)) choose(dateFromKey(key));
  } });
  const root = useRef(null);
  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDateKey(new Date())), 60000);
    const previous = document.activeElement;
    const board = [...root.current.parentElement.children].filter(el => el !== root.current && !el.matches('.modal-mask, .toast') && !el.inert);
    board.forEach(el => { el.inert = true; });
    if (!modalOpen) root.current.focus();
    return () => {
      window.clearInterval(timer);
      board.forEach(el => { el.inert = false; });
      previous?.focus?.({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const dismiss = e => {
      if (e.key !== 'Escape' || modalOpen) return;
      if (moodOpen) setMoodOpen(false);
      else if (side === true && window.matchMedia('(max-width: 850px)').matches) setSide(null);
      else if (query) setQuery('');
      else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [moodOpen, side, query, modalOpen]);

  const step = direction => {
    choose(mode === 'day' || mode === 'week' ? plusDays(date, direction * (mode === 'day' ? 1 : 7))
      : shiftMonth(date, direction * (mode === 'month' ? 1 : 12)));
  };
  const jump = day => { setWeekStart(monday(day)); close(); };
  const showDay = day => { choose(day); setMode('day'); setSide(null); };
  const checkIn = day => { choose(day); setMoodOpen(true); setSide(true); root.current.querySelector('.wc-sidebar').scrollTop = 0; };
  const open = (day, item) => {
    if (item?.summary) return showDay(day);
    choose(day);
    if (item?.group === 'deadline') return onOpenDeadline(item.row);
    onEvent(day, item?.row);
  };
  const listProps = { agenda, open, add: day => open(day), filtered: Boolean(query.trim() || hidden.length) };
  const miniProps = { selected, today, agenda };
  const label = mode === 'year' ? year + '年' : mode === 'week'
    ? week[0].getFullYear() + '年' + shortDate(week[0]) + ' – ' + shortDate(week[6])
    : mode === 'day' ? year + '年' + shortDate(date) : monthName(date);
  const count = (mode === 'day' ? [date] : mode === 'week' ? week : range)
    .reduce((sum, day) => sum + (mode === 'month' && day.getMonth() !== date.getMonth() ? 0 : agenda.get(localDateKey(day))?.length || 0), 0);
  const activeMood = byDate.get(selected);

  return <div ref={root} tabIndex={-1} className="wbcal mood-calendar" aria-label="日历与心情"
    data-side={side ?? 'auto'} onClickCapture={drag.clickCapture} onPointerDownCapture={drag.resetClick}>
    <header className="wc-header">
      <nav className="wc-tabs" aria-label="工作区">
        <button onClick={close}><Columns3 size={16} />周看板</button>
        <span aria-current="page"><CalendarDays size={16} />日历</span>
      </nav>
      <nav className="wc-modes" aria-label="日历视图">
        {Object.entries(modes).map(([key, text]) => <button key={key} aria-pressed={mode === key}
          onClick={() => setMode(key)}>{text}</button>)}
      </nav>
      <div className="wc-tools">
        <label><Search size={16} /><input type="search" aria-label="搜索当前视图" placeholder="搜索日程" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <button className="wc-primary" aria-label="新建日程" onClick={() => open(date)}><Plus size={18} /><span>新建日程</span></button>
      </div>
    </header>
    <div className="wc-body">
      <button className="wc-shade" aria-label="收起侧栏" onClick={() => { setSide(null); setMoodOpen(false); }} />
      <aside className="wc-sidebar">
        <div className="wc-row wc-side-header"><strong>日历</strong>
          <button aria-label="关闭侧栏" onClick={() => { setSide(null); setMoodOpen(false); }}><X size={18} /></button>
        </div>
        <div hidden={moodOpen}>
          <div className="wc-row"><strong>{monthName(date)}</strong>
            <button aria-label="日历上月" onClick={() => choose(shiftMonth(date, -1))}><ChevronLeft size={16} /></button>
            <button aria-label="日历下月" onClick={() => choose(shiftMonth(date, 1))}><ChevronRight size={16} /></button></div>
          <MiniMonth {...miniProps} date={date} choose={day => { choose(day); setSide(null); }} />
          <div className="wc-row wc-divider"><strong>我的日历</strong>
            <button className="wc-text" onClick={() => setHidden(hidden.length ? [] : Object.keys(groups))}>{hidden.length ? '显示全部' : '全部隐藏'}</button></div>
          {Object.entries(groups).map(([key, group]) => <button className="wc-filter" key={key} style={tint(key)}
            aria-pressed={!hidden.includes(key)} onClick={() => setHidden(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])}>
            <i>{!hidden.includes(key) && <Check size={13} strokeWidth={3} />}</i>{group.label}
          </button>)}
          <div className="wc-row wc-divider"><strong>{shortDate(date)} · {weekdays[dayIndex(date)]}</strong>
            <button aria-label="记录心情" title="记录心情" onClick={() => checkIn(date)}>
              {activeMood ? <MoodFace id={activeMood} size={24} /> : <Smile size={18} />}
            </button></div>
          <DayList date={date} {...listProps} />
        </div>
        <div hidden={!moodOpen}><MoodPanel {...{ selected, today, moods, byDate, drag, choose }} dismiss={() => setMoodOpen(false)} /></div>
      </aside>
      <main className="wc-main">
        <div className="wc-toolbar">
          <button aria-label="切换侧栏" title="日历与筛选" onClick={() => setSide(old => !(old ?? !window.matchMedia('(max-width: 850px)').matches))}><PanelLeft size={18} /></button>
          <h2 aria-live="polite">{label}</h2><small>{query && '匹配 '}{count} 项</small>
          <button className="wc-mood-toggle" aria-label="心情与趋势" title="心情与趋势" onClick={() => moodOpen && side !== false ? setMoodOpen(false) : checkIn(date)}><Smile size={17} /></button>
          <button aria-label={'上一' + modes[mode]} onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          <button className="wc-today" onClick={() => choose(dateFromKey(today))}>今天</button>
          <button aria-label={'下一' + modes[mode]} onClick={() => step(1)}><ChevronRight size={18} /></button>
        </div>
        {mode === 'month' && <>
          <MonthView {...{ days, agenda, selected, today, byDate, drag, choose, showDay, open, jump, checkIn }} add={listProps.add} />
          <div className="wc-mobile-list"><div className="wc-row"><strong>{shortDate(date)} · {weekdays[dayIndex(date)]}</strong>
            <button onClick={() => jump(date)}>周看板 <ArrowUpRight size={14} /></button></div><DayList date={date} {...listProps} /></div>
        </>}
        {mode === 'year' && <div className="wc-year">{Array.from({ length: 12 }, (_, i) => {
          const first = new Date(year, i, 1);
          const pick = day => { choose(day); setMode('month'); };
          return <section key={i}><button className="wc-month-name" onClick={() => pick(first)}>{i + 1}月</button>
            <MiniMonth {...miniProps} date={first} choose={pick} /></section>;
        })}</div>}
        {(mode === 'day' || mode === 'week') && <div className={'wc-columns wc-' + mode}>
          {(mode === 'day' ? [date] : week).map(day => {
            const key = localDateKey(day);
            return <section key={key} data-date={key} data-chosen={key === selected}>
              <div className="wc-row"><button onClick={() => showDay(day)} aria-current={key === today ? 'date' : undefined}>
                {weekdays[dayIndex(day)]} · {day.getDate()}日</button>
                <button title="在周看板中打开" aria-label={'进入 ' + key + ' 所在周'} onClick={() => jump(day)}><ArrowUpRight size={15} /></button></div>
              <DayList date={day} {...listProps} />
            </section>;
          })}
        </div>}
      </main>
    </div>
    {drag.preview && <div className="mood-drag-preview" aria-hidden="true" style={{ left: drag.preview.x, top: drag.preview.y }}><MoodFace id={drag.preview.mood} size={32} /><span>{MOOD_BY_ID[drag.preview.mood].label}</span></div>}
  </div>;
}
