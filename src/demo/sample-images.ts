import type { CompareImageInput } from '../types';

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/**
 * Generates crisp, deterministic, self-contained SVG data-URL test images
 * with gridlines, geometric calibration markers, and intentional visual diffs
 * so every comparison mode (side-by-side, toggle, fade, onion-skin, difference,
 * anchoring, stretching, and 4-corner warping) is immediately meaningful offline.
 */
export function createSampleCardSvg(opts: {
  width: number;
  height: number;
  title: string;
  subtitle: string;
  bgA: string;
  bgB: string;
  accent: string;
  circleX: number;
  circleY: number;
  barWidth: number;
  badgeText: string;
}): string {
  const { width, height, title, subtitle, bgA, bgB, accent, circleX, circleY, barWidth, badgeText } = opts;
  return encodeSvg(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bgA}"/>
          <stop offset="100%" stop-color="${bgB}"/>
        </linearGradient>
        <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#bg)"/>
      <rect width="${width}" height="${height}" fill="url(#grid)"/>
      <!-- Calibration corner markers -->
      <path d="M 16 40 L 16 16 L 40 16" fill="none" stroke="#ffffff" stroke-width="3"/>
      <path d="M ${width - 40} 16 L ${width - 16} 16 L ${width - 16} 40" fill="none" stroke="#ffffff" stroke-width="3"/>
      <path d="M 16 ${height - 40} L 16 ${height - 16} L 40 ${height - 16}" fill="none" stroke="#ffffff" stroke-width="3"/>
      <path d="M ${width - 40} ${height - 16} L ${width - 16} ${height - 16} L ${width - 16} ${height - 40}" fill="none" stroke="#ffffff" stroke-width="3"/>

      <!-- Main card panel -->
      <rect x="64" y="64" width="${width - 128}" height="${height - 128}" rx="18" fill="rgba(15,23,42,0.55)" stroke="${accent}" stroke-width="3"/>
      <rect x="96" y="96" width="130" height="34" rx="17" fill="${accent}"/>
      <text x="161" y="118" fill="#0f172a" font-family="system-ui, sans-serif" font-size="15" font-weight="700" text-anchor="middle">${badgeText}</text>

      <text x="96" y="176" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="34" font-weight="800">${title}</text>
      <text x="96" y="210" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="18">${subtitle}</text>

      <!-- Progress bar & moving target marker for visual diff/onion-skin inspection -->
      <rect x="96" y="250" width="${width - 192}" height="24" rx="12" fill="rgba(255,255,255,0.14)"/>
      <rect x="96" y="250" width="${barWidth}" height="24" rx="12" fill="${accent}"/>

      <circle cx="${circleX}" cy="${circleY}" r="42" fill="${accent}" fill-opacity="0.88" stroke="#ffffff" stroke-width="4"/>
      <line x1="${circleX - 20}" y1="${circleY}" x2="${circleX + 20}" y2="${circleY}" stroke="#0f172a" stroke-width="3"/>
      <line x1="${circleX}" y1="${circleY - 20}" x2="${circleX}" y2="${circleY + 20}" stroke="#0f172a" stroke-width="3"/>

      <text x="96" y="${height - 92}" fill="#e2e8f0" font-family="ui-monospace, monospace" font-size="16">${width} × ${height} px</text>
    </svg>
  `);
}

export const PRESET_TWO_IMAGES: CompareImageInput[] = [
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Design Revision A',
      subtitle: 'Baseline layout with original alignment',
      bgA: '#1e293b',
      bgB: '#0f172a',
      accent: '#38bdf8',
      circleX: 540,
      circleY: 360,
      barWidth: 340,
      badgeText: 'REV A · 1.0',
    }),
    alt: 'Design Revision A baseline layout at 800 by 520 pixels',
    label: 'Revision A',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Design Revision B',
      subtitle: 'Shifted target circle and wider progress bar',
      bgA: '#1e293b',
      bgB: '#1e1b4b',
      accent: '#f472b6',
      circleX: 600,
      circleY: 345,
      barWidth: 460,
      badgeText: 'REV B · 1.1',
    }),
    alt: 'Design Revision B updated layout with shifted marker at 800 by 520 pixels',
    label: 'Revision B',
  },
];

export const PRESET_MISMATCHED_IMAGES: CompareImageInput[] = [
  {
    src: createSampleCardSvg({
      width: 800,
      height: 500,
      title: 'Desktop Capture',
      subtitle: 'Wide 800×500 reference frame',
      bgA: '#0f172a',
      bgB: '#1e3a8a',
      accent: '#60a5fa',
      circleX: 580,
      circleY: 350,
      barWidth: 420,
      badgeText: '800×500',
    }),
    alt: 'Desktop capture 800 by 500 pixels',
    label: 'Desktop 800×500',
  },
  {
    src: createSampleCardSvg({
      width: 600,
      height: 600,
      title: 'Square Export',
      subtitle: 'Mismatched 600×600 aspect ratio',
      bgA: '#14532d',
      bgB: '#052e16',
      accent: '#4ade80',
      circleX: 420,
      circleY: 420,
      barWidth: 310,
      badgeText: '600×600',
    }),
    alt: 'Square export 600 by 600 pixels',
    label: 'Square 600×600',
  },
  {
    src: createSampleCardSvg({
      width: 960,
      height: 440,
      title: 'Ultrawide Crop',
      subtitle: 'Mismatched 960×440 panoramic frame',
      bgA: '#581c87',
      bgB: '#1e1b4b',
      accent: '#e879f9',
      circleX: 700,
      circleY: 310,
      barWidth: 560,
      badgeText: '960×440',
    }),
    alt: 'Ultrawide crop 960 by 440 pixels',
    label: 'Ultrawide 960×440',
  },
];

export const PRESET_SIX_IMAGES: CompareImageInput[] = [
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 1 · Dawn',
      subtitle: 'Iteration 1 of 6',
      bgA: '#1e293b',
      bgB: '#0f172a',
      accent: '#38bdf8',
      circleX: 240,
      circleY: 360,
      barWidth: 120,
      badgeText: 'STEP 1/6',
    }),
    alt: 'Frame 1 Dawn iteration (Step 1/6, slate blue): target marker at far left (X 240, Y 360) and progress bar at 19% fill (120px)',
    label: 'Frame 1',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 2 · Morning',
      subtitle: 'Iteration 2 of 6',
      bgA: '#1e3a5f',
      bgB: '#0f172a',
      accent: '#2dd4bf',
      circleX: 320,
      circleY: 350,
      barWidth: 210,
      badgeText: 'STEP 2/6',
    }),
    alt: 'Frame 2 Morning iteration (Step 2/6, ocean teal): target marker shifted right to X 320, Y 350 and progress bar expanded to 33% fill (210px)',
    label: 'Frame 2',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 3 · Noon',
      subtitle: 'Iteration 3 of 6',
      bgA: '#14532d',
      bgB: '#0f172a',
      accent: '#a3e635',
      circleX: 400,
      circleY: 340,
      barWidth: 300,
      badgeText: 'STEP 3/6',
    }),
    alt: 'Frame 3 Noon iteration (Step 3/6, forest lime): target marker centered at X 400, Y 340 and progress bar expanded to 47% fill (300px)',
    label: 'Frame 3',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 4 · Afternoon',
      subtitle: 'Iteration 4 of 6',
      bgA: '#78350f',
      bgB: '#1c1917',
      accent: '#fbbf24',
      circleX: 480,
      circleY: 350,
      barWidth: 390,
      badgeText: 'STEP 4/6',
    }),
    alt: 'Frame 4 Afternoon iteration (Step 4/6, amber gold): target marker right of center at X 480, Y 350 and progress bar expanded to 61% fill (390px)',
    label: 'Frame 4',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 5 · Sunset',
      subtitle: 'Iteration 5 of 6',
      bgA: '#7f1d1d',
      bgB: '#18181b',
      accent: '#fb7185',
      circleX: 560,
      circleY: 360,
      barWidth: 480,
      badgeText: 'STEP 5/6',
    }),
    alt: 'Frame 5 Sunset iteration (Step 5/6, crimson rose): target marker near right at X 560, Y 360 and progress bar expanded to 75% fill (480px)',
    label: 'Frame 5',
  },
  {
    src: createSampleCardSvg({
      width: 800,
      height: 520,
      title: 'Frame 6 · Midnight',
      subtitle: 'Iteration 6 of 6',
      bgA: '#3b0764',
      bgB: '#09090b',
      accent: '#c084fc',
      circleX: 640,
      circleY: 355,
      barWidth: 570,
      badgeText: 'STEP 6/6',
    }),
    alt: 'Frame 6 Midnight iteration (Step 6/6, deep violet): target marker at far right (X 640, Y 355) and progress bar nearly full at 89% fill (570px)',
    label: 'Frame 6',
  },
];
