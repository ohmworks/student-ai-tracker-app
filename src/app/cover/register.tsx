import type { CSSProperties } from 'react';

// Sample page for the cover. The figures are consistent with each other: attended / conducted gives the percentage.
const dates = ['M 7', 'T 8', 'W 9', 'T 10', 'F 11', 'M 14', 'T 15', 'W 16', 'T 17', 'F 18'].map(day => day.split(' '));
const subjects = [
  { code: 'CS201', name: 'Data Structures', marks: 'P.P.PP.P.P', attended: 31, conducted: 36, target: 75 },
  { code: 'CS204', name: 'Operating Systems', marks: '.P.A..P.P.', attended: 27, conducted: 32, target: 75 },
  { code: 'MA203', name: 'Discrete Mathematics', marks: 'PA..APA...', attended: 24, conducted: 33, target: 75, recovery: 3 },
  { code: 'EC210', name: 'Digital Electronics Lab', marks: '...P....P.', attended: 14, conducted: 15, target: 80 },
];
const today = [
  { time: '09:00', name: 'Data Structures', room: 'B-204', state: 'Present', tone: 'positive' },
  { time: '11:00', name: 'Discrete Mathematics', room: 'A-112', state: 'Scheduled', tone: 'accent' },
];

/** A register page drawn with the workspace's own meters and badges. Decorative: the copy beside it says the same in words. */
export function Register() {
  return <div className="cover-register">
    <div className="cover-register-head"><strong>Attendance</strong><span>Autumn semester</span></div>
    <div className="cover-register-row cover-register-dates">
      <span>Subject</span>
      <span className="cover-register-marks">{dates.map(([day, number]) => <span key={number}>{day}<b>{number}</b></span>)}</span>
      <span>Against target</span>
    </div>
    {subjects.map(({ code, name, marks, attended, conducted, target, recovery }) => {
      const value = attended/conducted*100;
      return <div className="cover-register-row" key={code}>
        <span className="cover-register-subject"><strong>{name}</strong><small>{code} · {attended} of {conducted} present</small></span>
        <span className="cover-register-marks">{[...marks].map((mark, index) =>
          <span key={index} className={mark==='A' ? 'absent' : undefined}>{mark==='.' ? '' : mark}</span>)}</span>
        <span className="cover-register-result">
          <span className="cover-register-figure">{value.toFixed(2)}%</span>
          <span className={'bar'+(value<target ? ' negative' : '')}>
            <span className="bar-fill" style={{ inlineSize: value+'%' } as CSSProperties} />
            <span className="bar-target" style={{ insetInlineStart: target+'%' } as CSSProperties} />
          </span>
          <small className={recovery ? 'below' : undefined}>{recovery ? recovery+' classes to recover' : 'Target '+target+'%'}</small>
        </span>
      </div>;
    })}
    <div className="cover-register-today">
      <div className="cover-register-head"><strong>Today</strong><span>Friday 18 September</span></div>
      {today.map(({ time, name, room, state, tone }) => <div className="cover-register-class" key={time}>
        <span>{time}</span><strong>{name}</strong><span>{room}</span><span className={'badge '+tone}>{state}</span>
      </div>)}
    </div>
  </div>;
}
