// pop-ups (fate's choice cards and the headline banner) are off unless asked for in ⚙ (localStorage)
export const popupsOn = () => { try { return localStorage.getItem('bulwark.popups') === '1'; } catch (e) { return false; } };
// the moonlit lo-fi look (render/lofi.js) is a display choice kept the same way; a page can ask for it by default
let lofiMem = null;
export const lofiOn = () => {
  if (lofiMem !== null) return lofiMem;
  try { const v = localStorage.getItem('bulwark.lofi'); if (v !== null) return v === '1'; } catch (e) { /* private mode */ }
  return typeof globalThis !== 'undefined' && !!globalThis.BULWARK_LOFI;
};
export const setLofi = on => { lofiMem = !!on; try { localStorage.setItem('bulwark.lofi', on ? '1' : '0'); } catch (e) { /* private mode */ } };
