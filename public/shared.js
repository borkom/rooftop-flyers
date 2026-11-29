export const colors = {
  coral: ['#ff896b','#ffbcaa','#ad4541'],
  mint: ['#87e1bb','#c5f3d8','#347e71'],
  gold: ['#ffcc66','#ffe7a5','#ab6830'],
  lavender: ['#c2acf9','#e7d9ff','#7054a5']
};
export const $ = selector => document.querySelector(selector);
export const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
export const label = text => text[0].toUpperCase() + text.slice(1);
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
