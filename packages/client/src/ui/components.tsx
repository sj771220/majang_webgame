import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Arrow, Dice, ScoreStick, Sparkle, Star, Swirl, TileDoodle } from './doodles.js';

type BtnColor = 'yellow' | 'red' | 'mint' | 'blue' | 'pink' | 'paper' | 'ghost';

export function Button({
  color = 'yellow',
  block,
  small,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { color?: BtnColor; block?: boolean; small?: boolean }) {
  const cls = ['btn', color === 'yellow' ? '' : color === 'paper' ? 'paper-btn' : color, block && 'block', small && 'small', className]
    .filter(Boolean)
    .join(' ');
  return <button type="button" {...rest} className={cls} />;
}

export function Field({
  label,
  hint,
  error,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const message = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={message ? hintId : undefined} {...input} />
      {message && (
        <span id={hintId} className={error ? 'hint bad' : 'hint'}>
          {message}
        </span>
      )}
    </div>
  );
}

export function Paper({ children, wide, tilt = 'left' }: { children: ReactNode; wide?: boolean | undefined; tilt?: 'left' | 'right' }) {
  return (
    <div className={['paper', wide && 'wide', tilt === 'right' && 'tilt-right'].filter(Boolean).join(' ')}>
      <span className="tape tl" aria-hidden />
      <span className="tape tr" aria-hidden />
      {children}
    </div>
  );
}

export function Note({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <div className={error ? 'note error pop-in' : 'note'} role={error ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** 테이블 위에 흩어진 소품 낙서 (화면 가장자리) */
export function TableScatter() {
  return (
    <>
      <Dice className="scatter wobble" pips={5} size={54} style={{ top: '9%', left: '7%', transform: 'rotate(-12deg)' }} />
      <Dice className="scatter" pips={3} size={40} style={{ top: '15%', left: '13%', transform: 'rotate(18deg)' }} />
      <ScoreStick className="scatter" size={150} style={{ bottom: '12%', left: '4%', transform: 'rotate(-24deg)' }} />
      <ScoreStick className="scatter" size={130} dots={4} style={{ bottom: '8%', left: '9%', transform: 'rotate(-14deg)' }} />
      <TileDoodle className="scatter float" pins={1} size={62} style={{ top: '10%', right: '9%' }} />
      <TileDoodle className="scatter" pins={3} size={52} style={{ top: '18%', right: '4%', transform: 'rotate(14deg)' }} />
      <Star className="scatter wobble" size={44} style={{ bottom: '18%', right: '10%' }} />
      <Sparkle className="scatter" size={30} style={{ bottom: '28%', right: '5%' }} />
      <Swirl className="scatter" size={56} color="rgba(43,29,18,0.45)" style={{ top: '48%', left: '3%' }} />
      <Arrow className="scatter" size={80} color="rgba(255,90,78,0.75)" style={{ bottom: '6%', right: '22%', transform: 'rotate(-160deg)' }} />
    </>
  );
}
