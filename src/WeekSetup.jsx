import React, { useEffect, useRef, useState } from 'react';
import { CalendarPlus, Check, Copy, X } from 'lucide-react';
import { plusDays } from './calendar-agenda.mjs';
import './week-setup.css';

export const CALENDAR_LAYER = { id:'calendar', label:'日历日程', color:'#8664b0' };
const short = date => (date.getMonth() + 1) + '月' + date.getDate() + '日';
const range = date => short(date) + ' – ' + short(plusDays(date, 6));

export default function WeekSetup({ week, weekStart, layers, call, revision, onCreated, notify }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [selection, setSelection] = useState([]);
  const dialog = useRef(null);
  const path = '/board/weeks/' + week;

  useEffect(() => {
    let current = true;
    setError('');
    call(path).then(value => {
      if (current) setPreview(value);
    }).catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [call, path, revision, attempt]);

  useEffect(() => {
    if (!copying || !dialog.current) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [copying]);

  if (error) return <div className="week-intro" role="alert">读取周看板失败：{error}
    <button onClick={() => setAttempt(n => n + 1)}>重试</button></div>;
  if (!preview || preview.week !== week || preview.initialized) return null;
  const options = layers.filter(layer => preview.counts[layer.id]);
  const total = key => preview.counts[key].events + preview.counts[key].fills;
  const hasSource = options.some(layer => total(layer.id));
  const begin = () => {
    setSelection(options.filter(layer => layer.id !== 'once' && total(layer.id)).map(layer => layer.id));
    setCopying(true);
  };
  const create = async selected => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await call(path, { method:'POST', body:JSON.stringify({ layers:selected }) });
      setCopying(false);
      setPreview(null);
      await onCreated(selected);
      notify(selected.length ? '已复制 ' + result.copied + ' 个日程、' + result.painted + ' 个色块' : '已创建空白周看板');
    } catch (e) {
      setCopying(false);
      setAttempt(n => n + 1);
      notify(e.message);
    } finally { setBusy(false); }
  };
  return <div className="week-intro">
    <CalendarPlus size={19} aria-hidden="true" />
    <div className="week-intro-title"><strong>创建新的一周</strong><span>{range(weekStart)} · 日历日程独立显示</span></div>
    <div className="week-intro-actions">
      <button disabled={busy} onClick={() => create([])}>从零开始</button>
      <button className="week-copy-primary" disabled={busy || !hasSource} title={hasSource ? '选择要复制的图层' : '上周没有可复制的安排'} onClick={begin}>
        <Copy size={14} />复制上周</button>
    </div>
    {copying && <dialog className="week-copy" ref={dialog} aria-labelledby="week-copy-heading"
      onCancel={e => { e.preventDefault(); if (!busy) setCopying(false); }}>
      <div className="week-copy-head"><strong id="week-copy-heading">复制上周的安排</strong>
        <button aria-label="关闭复制" disabled={busy} onClick={() => setCopying(false)}><X size={17}/></button></div>
      <p>{range(plusDays(weekStart, -7))} → {range(weekStart)}</p>
      <fieldset disabled={busy}><legend>选择图层</legend>
        {options.map(({ id, label, color }) => <label key={id}>
          <input type="checkbox" aria-label={label} checked={selection.includes(id)} disabled={!total(id)}
            onChange={e => setSelection(e.target.checked ? [...selection, id] : selection.filter(key => key !== id))}/>
          <i style={{ background:color }} />{label}
          <small>{preview.counts[id].events} 个日程 · {preview.counts[id].fills} 个色块</small>
        </label>)}
      </fieldset>
      <p>副本只属于本周，修改不会影响上周。日历日程、实际记录、截止提醒和完成状态不会复制。</p>
      <div className="week-intro-actions">
        <button disabled={busy} onClick={() => setCopying(false)}>取消</button>
        <button className="week-copy-primary" disabled={busy || !selection.length} onClick={() => create(selection)}>
          <Check size={15}/>{busy ? '正在复制…' : '确认复制'}</button>
      </div>
    </dialog>}
  </div>;
}
