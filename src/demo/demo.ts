import '../index';
import type { Y11nImageCompare } from '../index';
import type { ThemeMode } from '../types';
import {
  PRESET_MISMATCHED_IMAGES,
  PRESET_SIX_IMAGES,
  PRESET_TWO_IMAGES,
} from './sample-images';

const compareEl = document.querySelector<Y11nImageCompare>('#demo-compare');
const fileInput = document.querySelector<HTMLInputElement>('#demo-file-upload');
const themeSelect = document.querySelector<HTMLSelectElement>('#demo-theme');
const eventLog = document.querySelector<HTMLSpanElement>('#demo-event-log');

let activeObjectUrls: string[] = [];

function revokeObjectUrls(): void {
  for (const url of activeObjectUrls) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls = [];
}

if (compareEl) {
  // Load default 2-image preset
  compareEl.images = PRESET_TWO_IMAGES;

  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      revokeObjectUrls();
      const preset = btn.dataset['preset'];
      if (preset === 'two') {
        compareEl.images = PRESET_TWO_IMAGES;
      } else if (preset === 'mismatched') {
        compareEl.images = PRESET_MISMATCHED_IMAGES;
      } else if (preset === 'six') {
        compareEl.images = PRESET_SIX_IMAGES;
      } else if (preset === 'eight') {
        compareEl.images = [
          ...PRESET_SIX_IMAGES,
          ...PRESET_TWO_IMAGES,
        ];
      } else if (preset === 'broken') {
        compareEl.images = [
          PRESET_TWO_IMAGES[0]!,
          {
            src: '/non-existent-broken-image.png',
            alt: 'Broken image sample',
            label: 'Broken URL',
          },
          PRESET_TWO_IMAGES[1]!,
        ];
      } else if (preset === 'one') {
        compareEl.images = [PRESET_TWO_IMAGES[0]!];
      } else if (preset === 'empty') {
        compareEl.images = [];
      }
      compareEl.resetView();
    });
  });

  if (themeSelect) {
    themeSelect.addEventListener('change', () => {
      const val = themeSelect.value as ThemeMode;
      compareEl.theme = val;
      if (val === 'auto') {
        document.documentElement.style.colorScheme = 'light dark';
      } else {
        document.documentElement.style.colorScheme = val;
      }
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const files = fileInput.files;
      if (!files || files.length === 0) return;
      revokeObjectUrls();
      const items = [...files].slice(0, 6).map((file, idx) => {
        const url = URL.createObjectURL(file);
        activeObjectUrls.push(url);
        return {
          src: url,
          alt: file.name,
          label: file.name || `Upload ${idx + 1}`,
        };
      });
      compareEl.images = items;
      compareEl.resetView();
    });
  }

  const logEvent = (e: Event) => {
    if (!eventLog) return;
    const ce = e as CustomEvent;
    eventLog.textContent = `${e.type}: ${JSON.stringify(ce.detail)}`;
  };

  for (const evt of [
    'y11n-mode-change',
    'y11n-selection-change',
    'y11n-transform-change',
    'y11n-images-change',
    'y11n-warning',
  ]) {
    compareEl.addEventListener(evt, logEvent);
  }
}
