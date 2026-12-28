// The life of one product. A step can only move forward along these arrows; anything else is refused.
export const STATES=Object.freeze({
  found:['sourced','rejected'],
  sourced:['matched','rejected'],
  matched:['priced','rejected'],
  priced:['drafted','rejected'],
  drafted:['publishing','rejected'],
  // Publishing has three honest outcomes. "ambiguous" means: we do not know. Look on eBay by hand, never retry blindly.
  publishing:['live','ambiguous','drafted'],
  ambiguous:['live','drafted'],
  live:['ended'],
  ended:[],
  rejected:[],
});
export function assertMove(from,to){
  if(!STATES[from]?.includes(to))throw Object.assign(new Error('invalid_transition'),{code:'invalid_transition',detail:{from,to}});
  return to;
}
