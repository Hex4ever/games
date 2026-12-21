// Weapon definitions shared by client and server
export const WEAPONS = {
  pistol: { id: 'pistol', name: 'M9 Sidearm', slot: 2, model: 'pistol', dmg: 26, head: 2.0, rate: 0.17, auto: false,
    mag: 12, reload: 1.3, spread: 0.008, moveSpread: 0.02, range: 90, pellets: 1, recoil: 0.025, zoom: 1.25, speed: 1.0,
    desc: 'Reliable sidearm. Always with you.' },
  rifle: { id: 'rifle', name: 'Vanguard AR', slot: 1, model: 'rifle', dmg: 24, head: 1.8, rate: 0.1, auto: true,
    mag: 30, reload: 2.1, spread: 0.006, moveSpread: 0.03, range: 140, pellets: 1, recoil: 0.018, zoom: 1.5, speed: 0.95,
    desc: 'Accurate all-rounder for mid range.' },
  smg: { id: 'smg', name: 'Viper SMG', slot: 1, model: 'smg', dmg: 17, head: 1.5, rate: 0.062, auto: true,
    mag: 35, reload: 1.6, spread: 0.014, moveSpread: 0.022, range: 70, pellets: 1, recoil: 0.012, zoom: 1.3, speed: 1.08,
    desc: 'Blistering fire rate. Run and gun.' },
  shotgun: { id: 'shotgun', name: 'Breacher 12G', slot: 1, model: 'shotgun', dmg: 13, head: 1.4, rate: 0.85, auto: false,
    mag: 6, reload: 2.4, spread: 0.065, moveSpread: 0.02, range: 32, pellets: 9, recoil: 0.07, zoom: 1.2, speed: 1.0,
    desc: 'Devastating up close. Clears rooms.' },
  sniper: { id: 'sniper', name: 'Longshot .338', slot: 1, model: 'sniper', dmg: 95, head: 2.5, rate: 1.25, auto: false,
    mag: 5, reload: 2.8, spread: 0.0005, moveSpread: 0.09, hipSpread: 0.06, range: 500, pellets: 1, recoil: 0.09, zoom: 4.5, speed: 0.92,
    scope: true, desc: 'One shot, one kill. Scope with right-click.' },
  lmg: { id: 'lmg', name: 'Thunder LMG', slot: 1, model: 'lmg', dmg: 21, head: 1.6, rate: 0.085, auto: true,
    mag: 80, reload: 3.6, spread: 0.011, moveSpread: 0.035, range: 120, pellets: 1, recoil: 0.016, zoom: 1.4, speed: 0.85,
    desc: 'Huge magazine. Suppress the enemy.' },
};
export const PRIMARIES = ['rifle', 'smg', 'shotgun', 'sniper', 'lmg'];
export const MAX_HP = 100;
export const RESPAWN_TIME = 4;
export const MATCH_TIME = 600; // 10 minutes
export const INTERMISSION = 15;
