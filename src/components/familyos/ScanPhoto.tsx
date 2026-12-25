import React from 'react';
import type { ImageSize, Point } from '@/lib/choreScan';

/** Each list item keeps one number and one color, in the photo and in the list. The
 * number carries the meaning: colors repeat after eight items. */
const MARK_COLORS = ['#ff2d55', '#00e5ff', '#ffd60a', '#30d158', '#ff9f0a', '#bf5af2', '#ffffff', '#64d2ff'];
export const markColor = (number: number): string => MARK_COLORS[(number - 1) % MARK_COLORS.length];

export interface PhotoMark {
  number: number;
  label: string;
  /** Closed traced shapes, as fractions of the photo. Empty when no shape stood out. */
  outlines: Point[][];
  /** Middle of the object. The number goes here when there is no outline. */
  center: Point;
}

interface Props {
  src: string;
  size: ImageSize;
  marks: PhotoMark[];
  /** The item picked in the list: the others fade. */
  selected: number | null;
  onSelect: (number: number) => void;
}

/** The number sits on the traced edge, at its highest point, so it does not hide the object. */
const anchor = (outline: Point[]): Point => outline.reduce((best, p) => (p[1] < best[1] ? p : best));

const ScanPhoto: React.FC<Props> = ({ src, size, marks, selected, onSelect }) => (
  // The photo is as large as fits, and never stretched: the outlines depend on its shape.
  <div className="w-full h-full flex items-center justify-center" style={{ containerType: 'size' }}>
  <div className="relative" style={{ aspectRatio: `${size.width} / ${size.height}`, width: `min(100cqw, ${(100 * size.width) / size.height}cqh)` }}>
    <img src={src} alt="Scanned room" className="absolute inset-0 w-full h-full" />
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1 1" preserveAspectRatio="none" role="img" aria-label="Outlined items">
      {marks.map((m, k) => m.outlines.map((outline, i) => {
        const points = outline.map((p) => p.join(',')).join(' ');
        const faded = selected !== null && selected !== m.number;
        return (
          <g key={`${k}-${i}`} data-mark={m.number} opacity={faded ? 0.2 : 1} onClick={() => onSelect(m.number)} className="cursor-pointer">
            <polygon points={points} fill={markColor(m.number)} fillOpacity={selected === m.number ? 0.3 : 0.12} stroke="#000" strokeWidth={5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <polygon points={points} fill="none" stroke={markColor(m.number)} strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        );
      }))}
    </svg>
    {marks.map((m, k) => (m.outlines.length > 0 ? m.outlines.map(anchor) : [m.center]).map(([x, y], i) => {
      const faded = selected !== null && selected !== m.number;
      return (
        <button
          key={`${k}-${i}`}
          type="button"
          onClick={() => onSelect(m.number)}
          aria-label={`Item ${m.number}: ${m.label}`}
          className="absolute min-w-5 h-5 px-1 rounded-full text-[11px] leading-5 font-bold text-black text-center border border-black -translate-x-1/2 -translate-y-1/2"
          style={{ left: `clamp(10px, ${x * 100}%, calc(100% - 10px))`, top: `clamp(10px, ${y * 100}%, calc(100% - 10px))`, backgroundColor: markColor(m.number), opacity: faded ? 0.3 : 1 }}
        >
          {m.number}
        </button>
      );
    }))}
  </div>
  </div>
);

export default ScanPhoto;
