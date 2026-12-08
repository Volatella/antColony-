// pop-ups (fate's choice cards and the headline banner) are off unless asked for in ⚙ (localStorage)
export const popupsOn = () => { try { return localStorage.getItem('bulwark.popups') === '1'; } catch (e) { return false; } };
