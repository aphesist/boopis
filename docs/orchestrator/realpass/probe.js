/* rewritten here: the notebook's copy has no probe.js. For each visible match: is it the top element at its centre, and what holds it */
const vis=(e)=>e.getClientRects().length>0&&!e.closest('[hidden]')&&getComputedStyle(e).visibility!=='hidden';
return {items:[...document.querySelectorAll(arguments[0])].filter(vis).map(e=>{const r=e.getBoundingClientRect();
 const h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); const b=[];
 if(e.closest('[inert]')) b.push('inert'); if(e.disabled) b.push('disabled'); if(getComputedStyle(e).pointerEvents==='none') b.push('pointer-events');
 return {hitIsIt:!!h&&(h===e||e.contains(h)||h.contains(e)&&h.closest('button,a,[role=button],label')===e.closest('button,a,[role=button],label')), blockers:b, hit:h?(h.tagName+'.'+(typeof h.className==='string'?h.className:'')).slice(0,80):null};})};
