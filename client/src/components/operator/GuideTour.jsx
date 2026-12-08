import { useEffect, useLayoutEffect, useState } from 'react';
import { Button } from './NetworkParts.jsx';

const RED = '#d93025';
const BUBBLE_W = 360;
const BUBBLE_H = 300;
const GAP = 64;

function place(rect) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const top = Math.min(Math.max(16, rect.top), h - BUBBLE_H - 16);
  if (rect.right + GAP + BUBBLE_W + 16 <= w) return { x: rect.right + GAP, y: top, from: [rect.right, rect.top + rect.height / 2], side: 'left' };
  if (rect.left - GAP - BUBBLE_W >= 16) return { x: rect.left - GAP - BUBBLE_W, y: top, from: [rect.left, rect.top + rect.height / 2], side: 'right' };
  const x = Math.min(Math.max(16, rect.left + rect.width / 2 - BUBBLE_W / 2), w - BUBBLE_W - 16);
  if (rect.bottom + GAP + BUBBLE_H + 16 <= h) return { x, y: rect.bottom + GAP, from: [rect.left + rect.width / 2, rect.bottom], side: 'top' };
  return { x, y: Math.max(16, rect.top - GAP - BUBBLE_H), from: [rect.left + rect.width / 2, rect.top], side: 'bottom' };
}

export default function GuideTour({ steps, onClose }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const step = steps[index];

  useLayoutEffect(() => {
    const el = document.querySelector(`[data-guide="${step.target}"]`);
    el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const measure = () => {
      const target = document.querySelector(`[data-guide="${step.target}"]`);
      if (target) {
        const r = target.getBoundingClientRect();
        setRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step.target]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(steps.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, steps.length]);

  if (!rect) return null;
  const spot = place(rect);
  const to = spot.side === 'left' ? [spot.x, spot.y + 28] : spot.side === 'right' ? [spot.x + BUBBLE_W, spot.y + 28] : spot.side === 'top' ? [spot.x + BUBBLE_W / 2, spot.y] : [spot.x + BUBBLE_W / 2, spot.y + BUBBLE_H];
  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[2000]" role="dialog" aria-label="Guide">
      <svg className="pointer-events-none absolute inset-0 size-full">
        <defs>
          <mask id="guide-hole">
            <rect width="100%" height="100%" fill="#fff" />
            <rect x={rect.left - 6} y={rect.top - 6} width={rect.width + 12} height={rect.height + 12} rx="12" fill="#000" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.45)" mask="url(#guide-hole)" />
        <rect x={rect.left - 6} y={rect.top - 6} width={rect.width + 12} height={rect.height + 12} rx="12" fill="none" stroke={RED} strokeWidth="3" />
        <line x1={spot.from[0]} y1={spot.from[1]} x2={to[0]} y2={to[1]} stroke={RED} strokeWidth="3" />
        <circle cx={spot.from[0]} cy={spot.from[1]} r="6" fill={RED} />
      </svg>
      <div className="absolute rounded-so-lg border-2 bg-white p-4 shadow-2xl" style={{ left: spot.x, top: spot.y, width: BUBBLE_W, borderColor: RED }}>
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-full text-xs font-bold text-white" style={{ background: RED }}>{index + 1}</span>
          <h4 className="font-display text-[15px] font-semibold">{step.title}</h4>
          <button type="button" aria-label="Close guide" className="ml-auto rounded-so-md px-1.5 text-lg leading-none text-so-text-muted hover:bg-so-base" onClick={onClose}>×</button>
        </div>
        <div className="mt-2 max-h-[190px] space-y-1.5 overflow-auto text-[13px] text-so-text-secondary">
          {step.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-so-text-muted">{index + 1} / {steps.length}</span>
          <div className="flex gap-2">
            <Button disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</Button>
            <Button variant="primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? 'Done' : 'Next'}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
