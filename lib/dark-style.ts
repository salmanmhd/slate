/**
 * Which dark palette to use: warm charcoal or true black. Separate from the
 * light/dark choice next-themes owns, and applied as `data-dark` on <html> so
 * the CSS can swap tokens without another class fighting next-themes.
 */
export type DarkStyle = 'warm' | 'black';

export const DARK_STYLE_KEY = 'slate:dark-style';

export function readDarkStyle(): DarkStyle {
  try {
    return window.localStorage.getItem(DARK_STYLE_KEY) === 'black' ? 'black' : 'warm';
  } catch {
    return 'warm';
  }
}

export function applyDarkStyle(style: DarkStyle) {
  document.documentElement.dataset.dark = style;
  try {
    window.localStorage.setItem(DARK_STYLE_KEY, style);
  } catch {
    /* private mode — the choice just will not persist */
  }
}

/** Runs before first paint (inlined in the layout) so black never flashes warm. */
export const DARK_STYLE_BOOT = `try{document.documentElement.dataset.dark=localStorage.getItem('${DARK_STYLE_KEY}')==='black'?'black':'warm'}catch(e){}`;
