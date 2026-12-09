export const suits = ['♠','♥','♣','♦'];
export const suitNames = ['پیک','دل','گشنیز','خشت'];
const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const faceNames = { J:'سرباز',Q:'بی‌بی',K:'شاه',A:'آس' };

export function card(id,{ classes='',pick=null,trump=null } = {}) {
  const suit = Math.floor(id/13);
  const rank = ranks[id%13];
  const mark = suits[suit];
  const label = (faceNames[rank] ?? rank)+' '+suitNames[suit]+(suit === trump ? '، حکم' : '');
  const color = suit%2 ? ' red' : '';
  const face = rank === 'A' || id%13 <= 8
    ? '<span class="suit-face" aria-hidden="true">'+mark+'</span>'
    : '<span class="court portrait-'+((id%13-9+suit)%4)+'" aria-hidden="true"></span>';
  const corner = '<b>'+rank+'</b><i>'+mark+'</i>';
  const content = '<span class="rank" aria-hidden="true">'+corner+'</span>'+face+
    '<span class="rank-mirror" aria-hidden="true">'+corner+'</span>';
  const name = 'card '+classes+color+(suit === trump ? ' trump-card' : '');
  if (pick === null) return '<div class="'+name+'" role="img" aria-label="'+label+'">'+content+'</div>';
  return '<button class="'+name+(pick ? ' pick' : '')+'" type="button" data-action="move" data-move="card" '+
    'data-value="'+id+'" aria-label="'+label+'"'+(pick ? '' : ' disabled')+'>'+content+'</button>';
}
