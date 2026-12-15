import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

export type ClockMode = 'hours' | 'minutes';

export function parseClockTime(value: string): { hour: number; minute: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}

export function formatClockTime(hour: number, minute: number): string | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Clock limits are only applied to a selected calendar day (normally today). */
export function isClockTimeAllowed(value: string, minimum?: string, maximum?: string): boolean {
  if (!parseClockTime(value)) return false;
  return (!minimum || (Boolean(parseClockTime(minimum)) && value >= minimum))
    && (!maximum || (Boolean(parseClockTime(maximum)) && value <= maximum));
}

/** Dial coordinate in percent, with zero at 12 o'clock and clockwise progression. */
export function clockDialPosition(tick: number, radiusPercent: number, divisions = 12) {
  const angle = tick / divisions * 2 * Math.PI;
  return { left: 50 + radiusPercent * Math.sin(angle), top: 50 - radiusPercent * Math.cos(angle) };
}

/** Pointer coordinates in dial percentages; exact minutes and both hour rings. */
export function clockValueAtPoint(mode:ClockMode,x:number,y:number):number|null{
  const dx=x-50,dy=y-50;
  if(Math.hypot(dx,dy)<8)return null;
  const angle=(Math.atan2(dx,-dy)+2*Math.PI)%(2*Math.PI);
  if(mode==='minutes')return Math.round(angle/(2*Math.PI)*60)%60;
  const tick=Math.round(angle/(2*Math.PI)*12)%12;
  return Math.hypot(dx,dy)<34 ? (tick===0?0:tick+12) : (tick===0?12:tick);
}
interface ClockDialProps {
  mode: ClockMode;
  hour: number;
  minute: number;
  minTime?: string;
  maxTime?: string;
  onPickHour: (hour: number) => void;
  onPickMinute: (minute: number) => void;
}

/** 24-hour clock dial: outer ring 01–12, inner ring 00 and 13–23. */
export function ClockTimeDial({ mode, hour, minute, minTime, maxTime, onPickHour, onPickMinute }: ClockDialProps) {
  const gesture=useRef<{id:number;x:number;y:number;dragged:boolean;value:number|null}|null>(null);
  const suppressClick=useRef(false);
  const [preview,setPreview]=useState<number|null>(null);
  const shownHour=mode==='hours'&&preview!==null?preview:hour;
  const shownMinute=mode==='minutes'&&preview!==null?preview:minute;
  const innerHour = shownHour === 0 || shownHour >= 13;
  const selected = mode === 'hours'
    ? clockDialPosition(shownHour % 12, innerHour ? 27 : 41)
    : clockDialPosition(shownMinute, 41, 60);
  function point(event:PointerEvent<HTMLDivElement>){
    const box=event.currentTarget.getBoundingClientRect();
    if(!box.width||!box.height)return null;
    const value=clockValueAtPoint(mode,(event.clientX-box.left)/box.width*100,(event.clientY-box.top)/box.height*100);
    if(value===null)return null;
    if(mode==='minutes')return isClockTimeAllowed(formatClockTime(hour,value)!,minTime,maxTime)?value:null;
    const min=parseClockTime(minTime??'')?.hour??0,max=parseClockTime(maxTime??'')?.hour??23;
    return value>=min&&value<=max?value:null;
  }
  function pointerDown(event:PointerEvent<HTMLDivElement>){
    if(!event.isPrimary||event.button!==0)return;
    suppressClick.current=false;
    gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,dragged:false,value:null};
  }
  function pointerMove(event:PointerEvent<HTMLDivElement>){
    const g=gesture.current;
    if(!g||g.id!==event.pointerId)return;
    if(!g.dragged&&Math.hypot(event.clientX-g.x,event.clientY-g.y)<4)return;
    if(!g.dragged){g.dragged=true;event.currentTarget.setPointerCapture?.(event.pointerId);}
    const value=point(event);
    if(value!==null){g.value=value;setPreview(value);}
  }
  function finish(event:PointerEvent<HTMLDivElement>,cancel=false){
    const g=gesture.current;
    if(!g||g.id!==event.pointerId)return;
    gesture.current=null;setPreview(null);
    if(!g.dragged)return;
    suppressClick.current=true;
    if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    if(cancel)return;
    const value=point(event)??g.value;
    if(value!==null){if(mode==='hours')onPickHour(value);else onPickMinute(value);}
  }
  return (
    <div className="clock-picker-dial" style={{touchAction:'none',userSelect:'none'}}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event=>finish(event)}
      onPointerCancel={event=>finish(event,true)} onLostPointerCapture={event=>finish(event,true)}
      onClickCapture={event=>{if(suppressClick.current&&event.detail!==0){suppressClick.current=false;event.preventDefault();event.stopPropagation();}}}
      role="group" aria-label={mode === 'hours' ? 'Stunde auf dem Zifferblatt auswählen' : 'Minute auf dem Zifferblatt auswählen'}>
      <svg viewBox="0 0 100 100" className="clock-picker-hand" aria-hidden="true" focusable="false">
        <line x1="50" y1="50" x2={selected.left} y2={selected.top} />
        <circle cx="50" cy="50" r="2.3" />
        <circle cx={selected.left} cy={selected.top} r="3.5" />
      </svg>
      {mode === 'hours'
        ? Array.from({ length: 24 }, (_, value) => {
          const inner = value === 0 || value >= 13;
          const point = clockDialPosition(value % 12, inner ? 27 : 41);
          return (
            <button className={`clock-picker-mark${shownHour === value ? ' is-selected' : ''}`}
              type="button" key={value} aria-label={`${value} Uhr`} aria-pressed={shownHour === value}
              disabled={Boolean((minTime && parseClockTime(minTime) && value < parseClockTime(minTime)!.hour)
                || (maxTime && parseClockTime(maxTime) && value > parseClockTime(maxTime)!.hour))}
              style={{ left: `${point.left}%`, top: `${point.top}%` }}
              onClick={() => onPickHour(value)}>{value === 0 ? '00' : String(value)}</button>
          );
        })
        : Array.from({ length: 12 }, (_, tick) => {
          const value = tick * 5;
          const point = clockDialPosition(tick, 41);
          return (
            <button className={`clock-picker-mark${shownMinute === value ? ' is-selected' : ''}`}
              type="button" key={value} aria-label={`${value} Minuten`} aria-pressed={shownMinute === value}
              disabled={!isClockTimeAllowed(formatClockTime(hour, value)!, minTime, maxTime)}
              style={{ left: `${point.left}%`, top: `${point.top}%` }}
              onClick={() => onPickMinute(value)}>{String(value).padStart(2, '0')}</button>
          );
        })}
    </div>
  );
}

interface ClockTimePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  /** Earliest allowed clock time on the currently selected day. */
  minTime?: string;
  /** Latest allowed clock time on the currently selected day. */
  maxTime?: string;
  /** Enables a live local-clock selection rather than a fixed time. */
  onNow?: () => void;
  nowActive?: boolean;
  nowTime?: string;
}

export function ClockTimePicker({
  id, value, onChange, label = 'Uhrzeit', minTime, maxTime, onNow, nowActive = false, nowTime,
}: ClockTimePickerProps) {
  const dialogTitle = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const hoursTabRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ClockMode>('hours');
  const [hourInput, setHourInput] = useState('09');
  const [minuteInput, setMinuteInput] = useState('00');

  const hour = /^\d{1,2}$/.test(hourInput) && Number(hourInput) <= 23 ? Number(hourInput) : null;
  const minute = /^\d{1,2}$/.test(minuteInput) && Number(minuteInput) <= 59 ? Number(minuteInput) : null;
  const formatted = hour === null || minute === null ? null : formatClockTime(hour, minute);
  const meetsMinimum = Boolean(formatted && isClockTimeAllowed(formatted, minTime, maxTime));

  function show() {
    const initial = isClockTimeAllowed(value, minTime, maxTime) ? value : minTime ?? maxTime ?? value;
    const parsed = parseClockTime(initial) ?? { hour: 9, minute: 0 };
    setHourInput(String(parsed.hour).padStart(2, '0'));
    setMinuteInput(String(parsed.minute).padStart(2, '0'));
    setMode('hours');
    setOpen(true);
  }
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  function confirm() {
    if (!formatted || !isClockTimeAllowed(formatted, minTime, maxTime)) return;
    onChange(formatted);
    close();
  }
  useEffect(() => {
    if (!open) return;
    hoursTabRef.current?.focus();
    function onEscape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [open]);

  function containFocus(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab') return;
    const elements = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []);
    if (!elements.length) return;
    if (event.shiftKey && document.activeElement === elements[0]) {
      event.preventDefault();
      elements[elements.length - 1].focus();
    } else if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) {
      event.preventDefault();
      elements[0].focus();
    }
  }

  return (
    <>
      <button id={id} ref={triggerRef} type="button" className="clock-picker-trigger"
        aria-haspopup="dialog" aria-expanded={open} aria-label={`${label} einstellen, aktuell ${value} Uhr${nowActive ? ', live' : ''}`}
        onClick={show}>
        <span className="clock-picker-trigger-value">{nowActive ? `Jetzt · ${value}` : value}</span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
          <path d="M12 6.5V12l3.8 2.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="clock-picker-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <section ref={dialogRef} className="clock-picker-dialog" role="dialog" aria-modal="true"
            aria-labelledby={dialogTitle} onKeyDown={containFocus}>
            <div className="clock-picker-dialog-header">
              <h2 id={dialogTitle}>{label} einstellen</h2>
              <button type="button" className="clock-picker-close" aria-label="Schließen" onClick={close}>×</button>
            </div>
            <p className="clock-picker-dialog-note">Zahl antippen oder den Zeiger mit Maus oder Finger ziehen.</p>
            <div className="clock-picker-digital" role="group" aria-label="Stunde oder Minute auswählen">
              <button type="button" ref={hoursTabRef} aria-pressed={mode === 'hours'}
                className={mode === 'hours' ? 'is-active' : ''} onClick={() => setMode('hours')}>
                {hour === null ? '--' : String(hour).padStart(2, '0')}
              </button>
              <span aria-hidden="true">:</span>
              <button type="button" aria-pressed={mode === 'minutes'}
                className={mode === 'minutes' ? 'is-active' : ''} onClick={() => setMode('minutes')}>
                {minute === null ? '--' : String(minute).padStart(2, '0')}
              </button>
            </div>
            <ClockTimeDial mode={mode} hour={hour ?? 9} minute={minute ?? 0} minTime={minTime} maxTime={maxTime}
              onPickHour={(next) => { setHourInput(String(next).padStart(2, '0')); setMode('minutes'); }}
              onPickMinute={(next) => setMinuteInput(String(next).padStart(2, '0'))} />
            <p className="clock-picker-ring-hint">{mode === 'hours'
              ? 'Äußerer Ring: 1–12 Uhr · Innerer Ring: 13–23 Uhr und 00 Uhr'
              : 'Minuten antippen oder minutengenau ziehen. Direkte Eingabe ist ebenfalls möglich.'}</p>
            <div className="clock-picker-manual">
              <label>Stunde (0–23)
                <input type="number" inputMode="numeric" min={parseClockTime(minTime ?? '')?.hour ?? 0} max={parseClockTime(maxTime ?? '')?.hour ?? 23} value={hourInput}
                  onChange={(event) => { setHourInput(event.target.value); setMode('hours'); }} />
              </label>
              <label>Minute (0–59)
                <input type="number" inputMode="numeric" min={hour === parseClockTime(minTime ?? '')?.hour ? parseClockTime(minTime ?? '')!.minute : 0}
                  max={hour === parseClockTime(maxTime ?? '')?.hour ? parseClockTime(maxTime ?? '')!.minute : 59} value={minuteInput}
                  onChange={(event) => { setMinuteInput(event.target.value); setMode('minutes'); }} />
              </label>
            </div>
            {(minTime || maxTime) && !meetsMinimum && <p className="clock-picker-minimum-hint" role="status">
              {minTime && `Frühestens ${minTime} Uhr. `}{maxTime && `Spätestens ${maxTime} Uhr.`}
            </p>}
            <div className="clock-picker-actions">
              {onNow && <button type="button" className="btn clock-picker-now" aria-pressed={nowActive}
                onClick={() => { onNow(); close(); }}>Jetzt{nowTime ? ` · ${nowTime} Uhr` : ''}</button>}
              <button type="button" className="btn" onClick={close}>Abbrechen</button>
              <button type="button" className="btn primary" disabled={!meetsMinimum} onClick={confirm}>Übernehmen</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
