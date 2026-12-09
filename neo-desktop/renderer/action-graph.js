const actionPanel = document.getElementById('neo-action-graph');
const actionPlay = document.getElementById('neo-action-play');
const actionStop = document.getElementById('neo-action-stop');
const actionLoad = document.getElementById('neo-action-load');
const actionTrack = document.getElementById('neo-action-track');
const actionLabel = document.getElementById('neo-action-clip');
const actionTime = document.getElementById('neo-action-time');
const actionCurve = document.getElementById('neo-action-curve');
const actionPlayhead = document.getElementById('neo-action-playhead');
const actionScrub = document.getElementById('neo-action-scrub');
const actionTimeline = document.getElementById('neo-timeline');
const plotPadding = {left:42,right:12,top:8,bottom:22};
let graphedClip;

function drawActionCurve() {
  if (actionPanel.hidden) return;
  const {width,height} = actionCurve.getBoundingClientRect();
  if (width <= 0 || height <= 0) return;
  const scale = Math.min(window.devicePixelRatio || 1,2);
  actionCurve.width = Math.round(width*scale);
  actionCurve.height = Math.round(height*scale);
  const ctx = actionCurve.getContext('2d');
  ctx.scale(scale,scale);
  const track = graphedClip?.tracks[Number(actionTrack.value)];
  const duration = graphedClip?.duration;
  const {left,right,top,bottom} = plotPadding;
  const w = width-left-right, h = height-top-bottom;
  if (!track || !duration || w <= 0 || h <= 0) return;
  const interpolate = track.createInterpolant();
  const colors = ['#e87c7e','#8fcf8c','#72bced','#e4bc75'];
  const count = Math.min(Math.ceil(w),1000);
  const samples = Array.from({length:count+1},(_,i)=>Array.from(interpolate.evaluate(i/count*duration)));
  // Sample the rendered curve and include authored keys when establishing the axis range.
  const keyStride = track.getValueSize();
  const cubic = track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline;
  const dimension = samples[0].length;
  const keyValue = (i,j) => track.values[i*keyStride+(cubic ? dimension : 0)+j];
  let low = Infinity, high = -Infinity;
  for (const point of samples) for (const value of point) {
    low = Math.min(low,value);
    high = Math.max(high,value);
  }
  for (let i=0;i<track.times.length;i++) for (let j=0;j<dimension;j++) {
    low = Math.min(low,keyValue(i,j));
    high = Math.max(high,keyValue(i,j));
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return;
  const margin = Math.max((high-low)*.08,.00001);
  low -= margin;
  high += margin;
  const x = t => left+t/duration*w;
  const y = v => top+(high-v)/(high-low)*h;
  ctx.font = '10px monospace';
  ctx.strokeStyle = '#363e46';
  ctx.fillStyle = '#acb8c2';
  for(let i=0;i<=4;i++) {
    const t = i/4*duration, xx=x(t);
    ctx.beginPath(); ctx.moveTo(xx,top); ctx.lineTo(xx,top+h); ctx.stroke();
    ctx.fillText(t.toFixed(2),Math.min(xx,width-36),height-6);
  }
  for(let i=0;i<=2;i++) {
    const v = high-(high-low)*i/2, yy=y(v);
    ctx.beginPath(); ctx.moveTo(left,yy); ctx.lineTo(width-right,yy); ctx.stroke();
    ctx.fillText(v.toPrecision(2),2,Math.max(11,yy+3));
  }
  const names = track.name.endsWith('quaternion') ? ['X','Y','Z','W'] :
    track.name.endsWith('morphTargetInfluences') ? [] : ['X','Y','Z'];
  ctx.save();
  ctx.beginPath(); ctx.rect(left,top,w,h); ctx.clip();
  for(let j=0;j<dimension;j++) {
    ctx.strokeStyle = colors[j%colors.length];
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    for(let i=0;i<=count;i++) {
      const px=left+i/count*w, py=y(samples[i][j]);
      if(i) ctx.lineTo(px,py); else ctx.moveTo(px,py);
    }
    ctx.stroke();
    const stride = Math.max(1,Math.ceil(track.times.length/180));
    for(let i=0;i<track.times.length;i+=stride) {
      ctx.fillRect(x(track.times[i])-1,y(keyValue(i,j))-1,2,2);
    }
  }
  ctx.restore();
  names.slice(0,dimension).forEach((name,index)=>{
    ctx.fillStyle = colors[index%colors.length];
    ctx.fillText(name,width-right-(names.length-index)*14,top+9);
  });
}

function updateActionClip() {
  actionPanel.hidden = !document.querySelector('[data-tab="s6"].active');
  if (actionPanel.hidden) return;
  const {clip} = window.neoAnimationView();
  if (clip !== graphedClip || !actionTrack.options.length) {
    graphedClip = clip;
    actionTrack.replaceChildren(...(clip?.tracks.map((track,index)=>new Option(track.name,index)) ?? []));
  }
  const ready = Boolean(clip?.tracks.length);
  actionTrack.disabled = actionPlay.disabled = actionStop.disabled = actionScrub.disabled = !ready;
  actionPlayhead.hidden = !ready;
  actionLabel.textContent = ready ? clip.name || 'Animation' : 'Load an animation to begin.';
  drawActionCurve();
  window.neoActionTick();
}

window.neoActionTick = () => {
  if (actionPanel.hidden) return;
  const {clip,playing,time} = window.neoAnimationView();
  const ratio = clip?.duration > 0 ? Math.min(1,time/clip.duration) : 0;
  actionScrub.value = ratio;
  actionPlay.textContent = playing ? 'Pause' : 'Play';
  actionPlayhead.style.left = `calc(${plotPadding.left}px + (100% - ${plotPadding.left+plotPadding.right}px) * ${ratio})`;
  actionTime.textContent = clip ? `${time.toFixed(2)} / ${clip.duration.toFixed(2)} s` : '';
};

function seekAction(ratio) {
  actionTimeline.value = Math.max(0,Math.min(1,ratio));
  actionTimeline.dispatchEvent(new Event('input'));
  window.neoActionTick();
}

actionPlay.addEventListener('click',()=>{ window.togglePlay(); window.neoActionTick(); });
actionStop.addEventListener('click',()=>{ window.stopAnimation(); window.neoActionTick(); });
actionLoad.addEventListener('click',()=>document.getElementById('anim-file-input').click());
actionTrack.addEventListener('change',drawActionCurve);
actionScrub.addEventListener('input',()=>seekAction(Number(actionScrub.value)));
actionCurve.addEventListener('pointerdown',event=>{
  if (!actionScrub.disabled) {
    const plot = actionCurve.getBoundingClientRect();
    seekAction((event.clientX-plot.left-plotPadding.left)/(plot.width-plotPadding.left-plotPadding.right));
  }
});
const selectWorkbenchTab = window.switchTab;
window.switchTab = id => { selectWorkbenchTab(id); updateActionClip(); };
document.getElementById('clip-select').addEventListener('change',updateActionClip);
window.addEventListener('neo-clips-loaded',updateActionClip);
window.addEventListener('neo-model-loaded',updateActionClip);
new ResizeObserver(drawActionCurve).observe(actionCurve.parentElement);
