import { createWindRenderer } from './wind-renderer.js';
const draw=createWindRenderer(document.querySelector('canvas'));
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const button=document.querySelector('button');
let playing=!motion.matches,phase=0,last=0,frame;
function tick(now){
  phase+=last?Math.min(now-last,80)*Math.PI*2/6300:0;
  last=now;draw(phase);frame=requestAnimationFrame(tick);
}
function refresh(){
  cancelAnimationFrame(frame);last=0;draw(phase);
  button.textContent=playing?'Pause wind':'Play wind';
  if(playing&&!document.hidden)frame=requestAnimationFrame(tick);
}
button.onclick=()=>{playing=!playing;refresh()};
motion.onchange=()=>{playing=!motion.matches;refresh()};
document.addEventListener('visibilitychange',refresh);refresh();
