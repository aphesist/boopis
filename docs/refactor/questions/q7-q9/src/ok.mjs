// sRGB hex <-> OKLCH (Bjorn Ottosson's OKLab matrices), used by the colour renders.
export const hex2rgb = (h) => { h = h.replace('#',''); if (h.length === 3) h = h.replace(/./g, (c) => c + c); return [0,2,4].map(i => parseInt(h.slice(i,i+2),16)/255); };
const lin = c => c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4;
const gam = c => c <= 0.0031308 ? 12.92*c : 1.055*c**(1/2.4)-0.055;
export function rgb2oklab([r,g,b]) { r=lin(r);g=lin(g);b=lin(b);
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b), m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b), s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  return [0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s]; }
export function oklab2rgb([L,a,b]) { const l=(L+0.3963377774*a+0.2158037573*b)**3, m=(L-0.1055613458*a-0.0638541728*b)**3, s=(L-0.0894841775*a-1.2914855480*b)**3;
  return [4.0767416621*l-3.3077115913*m+0.2309699292*s, -1.2684380046*l+2.6097574011*m-0.3413193965*s, -0.0041960863*l-0.7034186147*m+1.7076147010*s].map(gam); }
export const hex2oklch = (h) => { const [L,a,b]=rgb2oklab(hex2rgb(h)); return {L, C:Math.hypot(a,b), H:((Math.atan2(b,a)*180/Math.PI)+360)%360}; };
export const oklch2hex = ({L,C,H}) => { const a=C*Math.cos(H*Math.PI/180), b=C*Math.sin(H*Math.PI/180); const rgb=oklab2rgb([L,a,b]).map(v=>Math.min(1,Math.max(0,v))); return '#'+rgb.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join(''); };
export const fmt = ({L,C,H}) => `oklch(${(L*100).toFixed(1)}% ${C.toFixed(3)} ${H.toFixed(0)})`;
