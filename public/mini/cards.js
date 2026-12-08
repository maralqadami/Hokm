export const suits = ['♠','♥','♣','♦'];
export const suitNames = ['پیک','دل','گشنیز','خشت'];
const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const faceNames = { J:'سرباز',Q:'بی‌بی',K:'شاه',A:'آس' };

const pipLayouts = {
  1:'.......x.......',
  2:'.x...........x.',
  3:'.x.....x.....x.',
  4:'x.x.........x.x',
  5:'x.x....x....x.x',
  6:'x.x...x.x...x.x',
  7:'x.x.x.x.x...x.x',
  8:'x.x.x.x.x.x.x.x',
  9:'x.xx.x.x.x.xx.x',
  10:'x.xxxx...xxxx.x',
};

export function card(id,{ classes='',pick=null,trump=null } = {}) {
  const suit = Math.floor(id/13);
  const rank = ranks[id%13];
  const mark = suits[suit];
  const number = rank === 'A' ? 1 : Number(rank);
  const label = (faceNames[rank] ?? rank)+' '+suitNames[suit]+(suit === trump ? '، حکم' : '');
  const color = suit%2 ? ' red' : '';
  const face = pipLayouts[number]
    ? '<span class="pips'+(number === 1 ? ' ace' : '')+'" aria-hidden="true">'+
      [...pipLayouts[number]].map(cell => cell === 'x' ? '<i class="pip">'+mark+'</i>' : '<i></i>').join('')+'</span>'
    : '<span class="court portrait-'+((id%13-9+suit)%4)+'" aria-hidden="true"></span>';
  const corner = '<b>'+rank+'</b><i>'+mark+'</i>';
  const content = '<span class="rank" aria-hidden="true">'+corner+'</span>'+face+
    '<span class="rank-mirror" aria-hidden="true">'+corner+'</span>';
  const name = 'card '+classes+color+(suit === trump ? ' trump-card' : '');
  if (pick === null) return '<div class="'+name+'" role="img" aria-label="'+label+'">'+content+'</div>';
  return '<button class="'+name+(pick ? ' pick' : '')+'" type="button" data-action="move" data-move="card" '+
    'data-value="'+id+'" aria-label="'+label+'"'+(pick ? '' : ' disabled')+'>'+content+'</button>';
}
