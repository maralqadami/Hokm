import { card } from './cards.js?v=4';

export const frameTime = { opening:1120, deal:1020, trump:590, card:420, trick:880, round:850 };
const glide = 'cubic-bezier(.16,.76,.25,1)';
const center = element => {
  if (!element) return null;
  const box = element.getBoundingClientRect();
  return {x:box.x+box.width/2,y:box.y+box.height/2};
};
const delta = (from,to) => [to.x-from.x,to.y-from.y];
const vector = (x,y) => `translate(-50%,-50%) translate(${x}px,${y}px)`;
const lerp = (a,b,factor) => ({x:a.x+(b.x-a.x)*factor,y:a.y+(b.y-a.y)*factor});

export function cardOrigin(root, event) {
  if (event?.type !== 'card') return null;
  return center(root.querySelector(`.fan [data-value="${event.card}"]`));
}

function seatCenter(stage,seat) {
  return center(stage.querySelector(`[data-seat="${seat}"] .seat-face`));
}

function createFlight(layer,at,style,content) {
  const item = document.createElement('div');
  item.className = style;
  item.innerHTML = content;
  const bounds = layer.getBoundingClientRect();
  item.style.left = (at.x-bounds.left)+'px';
  item.style.top = (at.y-bounds.top)+'px';
  layer.append(item);
  return item;
}

function flyBack(layer,origin,target,delay,rotation) {
  const item = createFlight(layer,origin,'flight-token card-back','<span>✦</span>');
  const [dx,dy] = delta(origin,target);
  item.animate([
    {transform:vector(0,0)+' rotate(-9deg) scale(.71)',opacity:0},
    {transform:vector(dx*.28,dy*.28-8)+` rotate(${rotation/2}deg) scale(.86)`,opacity:1,offset:.24},
    {transform:vector(dx*.88,dy*.88)+` rotate(${rotation}deg) scale(.66)`,opacity:1,offset:.87},
    {transform:vector(dx,dy)+` rotate(${rotation}deg) scale(.52)`,opacity:0},
  ],{delay,duration:280,easing:glide,fill:'both'});
}

function dealPackets(stage,layer,origin,cue,model) {
  const batches = cue.count === 5 ? [5] : [4,4];
  const newCards = [...stage.querySelectorAll('.fan .card')].filter(item => cue.count === 5 || !model.firstHand?.includes(Number(item.dataset.value)));
  for (const [wave,count] of batches.entries()) {
    for (let offset=0;offset<4;offset++) {
      const seat = (cue.ruler+offset)%4;
      const avatar = seatCenter(stage,seat);
      if (!avatar) continue;
      for (let i=0;i<count;i++) {
        const delay = 52+wave*298+offset*68+i*22;
        const face = seat === model.seat ? newCards[wave*4+i] : null;
        const end = center(face) ?? lerp(origin,avatar,.9);
        flyBack(layer,origin,end,delay,(i-count/2)*8);
        face?.animate([{opacity:0,translate:'0 7px'},{opacity:1,translate:'0 0'}],{
          delay:delay+214,duration:155,easing:glide,fill:'both',
        });
      }
    }
  }
}

function revealRuler(stage,layer,origin,cue) {
  for (const [index,[seat,id]] of cue.draw.entries()) {
    const avatar = seatCenter(stage,seat);
    if (!avatar) continue;
    const target = lerp(origin,avatar,.57);
    const [dx,dy] = delta(origin,target);
    const angle = seat%2===0 ? -9 : 12;
    const draw = createFlight(layer,origin,'flight-token drawn-card',card(id));
    draw.animate([
      {transform:vector(0,0)+' rotate(-9deg) scale(.5)',opacity:0},
      {transform:vector(dx,dy)+` rotate(${angle}deg) scale(.94)`,opacity:1,offset:.44},
      {transform:vector(dx,dy)+` rotate(${angle}deg) scale(.94)`,opacity:1,offset:.82},
      {transform:vector(dx*.35,dy*.35)+' scale(.36)',opacity:0},
    ],{delay:index*85,duration:cue.draw.length ? 700 : 290,easing:glide,fill:'both'});
  }
  const ruler = seatCenter(stage,cue.ruler);
  if (!ruler) return;
  const [dx,dy] = delta(origin,{x:ruler.x+13,y:ruler.y-19});
  const crown = createFlight(layer,origin,'crown-flight','♛');
  crown.animate([
    {transform:vector(0,0)+' scale(.4)',opacity:0},
    {transform:vector(0,0)+' scale(1.43)',opacity:1,offset:.29},
    {transform:vector(dx,dy)+' scale(.9)',opacity:1,offset:.91},
    {transform:vector(dx,dy)+' scale(.74)',opacity:0},
  ],{delay:cue.draw.length ? 550 : 30,duration:cue.draw.length ? 480 : 470,easing:glide,fill:'both'});
}

function animatePlayedCard(stage,cue,source,model) {
  const played = stage.querySelector(`[data-played="${cue.seat}"]`);
  const target = center(played);
  const origin = (cue.seat===model.seat ? source : null) ?? seatCenter(stage,cue.seat);
  if (!target || !origin) return;
  const [dx,dy] = delta(target,origin);
  const turn = dx < 0 ? -12 : 12;
  played.animate([
    {transform:vector(dx,dy)+` rotate(${turn}deg) scale(.73)`,opacity:.28},
    {transform:vector(dx*.38,dy*.38-15)+` rotate(${-turn/2}deg) scale(1.07)`,opacity:1,offset:.56},
    {transform:vector(0,0)+' rotate(0) scale(1)',opacity:1},
  ],{duration:380,easing:glide,fill:'both'});
}

function gatherTrick(stage,cue) {
  const stack = stage.querySelector(cue.won ? '.taken-set.mine' : '.taken-set.theirs');
  const winner = center(stack?.querySelector('.taken-cards')) ?? seatCenter(stage,cue.winner);
  if (!winner) return;
  for (const [index,played] of [...stage.querySelectorAll('.trick-card')].entries()) {
    const start = center(played);
    const [dx,dy] = delta(start,winner);
    played.animate([
      {transform:vector(0,0)+' scale(1)',opacity:1},
      {transform:vector(dx*.22,dy*.22-7)+' rotate(-8deg) scale(.87)',opacity:1,offset:.28},
      {transform:vector(dx,dy)+' rotate(19deg) scale(.27)',opacity:0},
    ],{delay:420+index*26,duration:320,easing:'cubic-bezier(.5,.02,.78,.45)',fill:'both'});
  }
  stack?.animate([
    {scale:1},{scale:1.28},{scale:1},
  ],{delay:700,duration:150,easing:glide});
}

export function runMotion(root,cue,model,from) {
  if (!cue || typeof Element.prototype.animate !== 'function') return;
  const stage = root.querySelector('.play-stage');
  const layer = stage?.querySelector('.flight-layer');
  if (!layer) return;
  const origin = center(stage.querySelector('.deck-stack')) ?? center(stage.querySelector('.arena'));
  if (cue.type === 'deal') dealPackets(stage,layer,origin,cue,model);
  if (cue.type === 'opening') revealRuler(stage,layer,origin,cue);
  if (cue.type === 'card') animatePlayedCard(stage,cue,from,model);
  if (cue.type === 'trick') gatherTrick(stage,cue);
  if (cue.type === 'trump') {
    stage.querySelector('.announced-suit')?.animate([{scale:.42,opacity:.2},{scale:1.22,opacity:1,offset:.55},{scale:1,opacity:1}],{duration:410,easing:glide,fill:'both'});
    stage.querySelector('.trump-mark')?.animate([{scale:.82},{scale:1.16},{scale:1}],{delay:210,duration:270,easing:glide,fill:'both'});
  }
}
