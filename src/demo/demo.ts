import '../index';
import type { Y11nImageCompare } from '../index';
import type { ThemeMode } from '../types';
import {
  PRESET_MISMATCHED_IMAGES,
  PRESET_SIX_IMAGES,
  PRESET_TWO_IMAGES,
} from './sample-images';

const compareEl = document.querySelector<Y11nImageCompare>('#demo-compare');
const controlsEl = document.querySelector<HTMLElement>('#demo-controls');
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
  const presetButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-preset]')];
  const markActivePreset = (activeKey: string | null) => {
    for (const b of presetButtons) {
      b.setAttribute('aria-pressed', String(b.dataset['preset'] === activeKey));
    }
  };

  // Load default 2-image preset
  compareEl.images = PRESET_TWO_IMAGES;
  compareEl.diffDescription =
    'Revision B shifts the target circle right and up in the lower-right area and widens the central progress bar compared to Revision A.';
  markActivePreset('two');

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      revokeObjectUrls();
      if (fileInput) fileInput.value = '';
      const preset = btn.dataset['preset'] ?? null;
      markActivePreset(preset);
      if (preset === 'two') {
        compareEl.images = PRESET_TWO_IMAGES;
        compareEl.diffDescription =
          'Revision B shifts the target circle right and up in the lower-right area and widens the central progress bar compared to Revision A.';
      } else if (preset === 'mismatched') {
        compareEl.images = PRESET_MISMATCHED_IMAGES;
        compareEl.diffDescription = '';
      } else if (preset === 'six') {
        compareEl.images = PRESET_SIX_IMAGES;
        compareEl.diffDescription = '';
      } else if (preset === 'eight') {
        compareEl.images = [...PRESET_SIX_IMAGES, ...PRESET_TWO_IMAGES];
        compareEl.diffDescription = '';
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
        compareEl.diffDescription =
          'Dataset containing one intentionally broken image URL alongside two valid images.';
      } else if (preset === 'one') {
        compareEl.images = [PRESET_TWO_IMAGES[0]!];
        compareEl.diffDescription = '';
      } else if (preset === 'empty') {
        compareEl.images = [];
        compareEl.diffDescription = '';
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

  const isSupportedImageFile = (f: File): boolean =>
    f.type ? f.type.startsWith('image/') : /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|heic|heif)$/i.test(f.name);

  const loadFiles = (files: FileList | File[]) => {
    const imageFiles = [...files].filter(isSupportedImageFile);
    if (imageFiles.length === 0) {
      if (eventLog) {
        eventLog.textContent = 'Upload skipped: selected files did not contain any supported images.';
      }
      return;
    }
    revokeObjectUrls();
    markActivePreset(null);
    // Pass all selected files so <y11n-image-compare> surfaces its >6 clamp warning cleanly
    const items = imageFiles.map((file, idx) => {
      const url = URL.createObjectURL(file);
      activeObjectUrls.push(url);
      return {
        src: url,
        alt: file.name,
        label: file.name || `Upload ${idx + 1}`,
      };
    });
    compareEl.diffDescription = '';
    compareEl.images = items;
    compareEl.resetView();
  };

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      if (!fileInput.files || fileInput.files.length === 0) return;
      loadFiles(fileInput.files);
      fileInput.value = '';
    });
  }

  if (controlsEl) {
    controlsEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      controlsEl.classList.add('is-drag-over');
    });
    controlsEl.addEventListener('dragleave', (e) => {
      if (!controlsEl.contains(e.relatedTarget as Node | null)) {
        controlsEl.classList.remove('is-drag-over');
      }
    });
    controlsEl.addEventListener('drop', (e) => {
      e.preventDefault();
      controlsEl.classList.remove('is-drag-over');
      if (e.dataTransfer?.files?.length) {
        loadFiles(e.dataTransfer.files);
      }
    });
  }

  // Feature opt-outs: each checkbox toggles one boolean attribute on the playground element
  for (const box of document.querySelectorAll<HTMLInputElement>('input[data-feature-attr]')) {
    const attr = box.dataset['featureAttr']!;
    box.checked = compareEl.hasAttribute(attr);
    box.addEventListener('change', () => compareEl.toggleAttribute(attr, box.checked));
  }

  // Allowed modes: all checked = attribute removed; the last checked box cannot be cleared
  const modeBoxes = [...document.querySelectorAll<HTMLInputElement>('input[data-allowed-mode]')];
  for (const box of modeBoxes) {
    box.addEventListener('change', () => {
      const checked = modeBoxes.filter((b) => b.checked);
      if (checked.length === 0) {
        box.checked = true;
        return;
      }
      if (checked.length === modeBoxes.length) compareEl.modes = null;
      else compareEl.modes = checked.map((b) => b.dataset['allowedMode']) as Y11nImageCompare['modes'];
    });
  }

  const logEvent = (e: Event) => {
    if (!eventLog) return;
    const ce = e as CustomEvent;
    eventLog.textContent = `${e.type}: ${JSON.stringify(ce.detail)}`;
  };

  const diffSummaryOut = document.querySelector<HTMLSpanElement>('#demo-diff-summary');
  const showSummary = () => {
    if (diffSummaryOut) diffSummaryOut.textContent = JSON.stringify(compareEl.diffSummary);
  };
  compareEl.addEventListener('y11n-diff-change', showSummary);
  // Clears when measure-diff is turned off (the disabled event leaves diffSummary null)
  new MutationObserver(showSummary).observe(compareEl, { attributes: true, attributeFilter: ['measure-diff'] });

  for (const evt of [
    'y11n-mode-change',
    'y11n-view-change',
    'y11n-diff-change',
    'y11n-selection-change',
    'y11n-transform-change',
    'y11n-images-change',
    'y11n-warning',
  ]) {
    compareEl.addEventListener(evt, logEvent);
  }
}

// Styled examples: share the two-image preset and print each example's own <style> block as its source
for (const el of document.querySelectorAll<Y11nImageCompare>('y11n-image-compare[data-styled-example]')) {
  el.images = PRESET_TWO_IMAGES;
  el.diffDescription =
    'Revision B shifts the target circle right and up in the lower-right area and widens the central progress bar compared to Revision A.';
}
for (const code of document.querySelectorAll<HTMLElement>('code[data-css-for]')) {
  const style = document.querySelector(`style[data-example="${code.dataset['cssFor']}"]`);
  code.textContent = style?.textContent?.trim() ?? '';
}
