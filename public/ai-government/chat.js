(() => {
  const $ = id => document.getElementById(id);
  const services = window.services || [];
  const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  let selected, awaitingHelper=false, sequence=0;
  const startChoices=['I need a document','Register my business'];
  const business = s => /business|entrepreneur|legal entity|partnership/i.test(s.title);
  function element(tag, text, cls) {
    const el=document.createElement(tag);
    if (text) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function bottom(){ requestAnimationFrame(()=>{const list=$('messages');list.scrollTop=list.scrollHeight;list.lastElementChild?.scrollIntoView({block:'nearest'});}); }
  function message(text,who='assistant') {
    const el=element('div',text,'message '+who);
    $('messages').append(el); bottom(); return el;
  }
  function choices(parent, labels) {
    const row=element('div','','choices');
    const context=selected;
    for(const label of labels){
      const btn=element('button',label); btn.type='button';
      btn.onclick=()=>{selected=context;awaitingHelper=false;respond(label);}; row.append(btn);
    }
    parent.append(row); bottom();
  }
  function link(parent,label,url){
    const a=element('a',label,'service-link');a.href=url;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);
  }
  function options(kind){
    selected=null;
    const list=services.filter(s=>kind==='business'?business(s):!business(s));
    choices(message(kind==='business'?'Which type of business are you registering?':'Which document do you need?'),list.map(s=>s.title));
  }
  function show(s){
    selected=s;
    const card=message('');
    card.append(element('h3',s.title),element('p',s.description));
    if(s.steps?.length)card.append(element('p',s.steps[0]));
    link(card,s.actionUrl?'Continue on the government portal ↗':'Open official service ↗',s.actionUrl||s.url);
    if(s.actionUrl && s.actionUrl!==s.url)link(card,'Official requirements ↗',s.url);
    choices(card,['Show checklist','Build a custom helper']);
  }
  function unknown(){
    selected=null;
    const msg=message('I couldn’t match that to a verified service. You can browse the eGov portal or choose a service below.');
    link(msg,'Browse Kazakhstan eGov ↗','https://egov.kz/en');
    choices(msg,services.map(s=>s.title));
  }
  async function respond(raw){
    const text=raw.trim().slice(0,500);if(!text)return;
    const seq=++sequence;
    message(text,'user');$('input').value='';
    const n=normalize(text);
    if(selected && !awaitingHelper && n==='build a custom helper'){
      awaitingHelper=true;
      message('What would you like the helper to do for “'+selected.title+'”? Describe the tool without sharing personal details.');
      $('input').focus();
      return;
    }
    if(selected && (awaitingHelper || /custom helper|custom solution|build (a|an|me)|calculator|custom form|make (a|an|me)/.test(n))){
      awaitingHelper=false;
      window.buildCustomHelper(message(''),selected,text);
      bottom();return;
    }
    if(selected && /checklist/.test(n)){
      window.renderChecklist(message(''),{title:selected.title,items:selected.steps,url:selected.url});
      bottom();return;
    }
    const familyService = (id) => services.find(s=>s.id===id);
    if (/newborn|new baby|register.*birth|first birth certificate/.test(n))return familyService('newborn')?show(familyService('newborn')):unknown();
    if (/apply.*marriage|register.*marriage|get married|getting married/.test(n))return familyService('wedding')?show(familyService('wedding')):unknown();
    const family = /birth/.test(n)?['birth','newborn']:/marriage|wedding/.test(n)?['marriage','wedding']:null;
    if(family && !/duplicate|reissu|replac|lost|another copy|copy of/.test(n) && !services.some(s=>normalize(s.title)===n)){
      selected=null;
      const available=family.map(familyService).filter(Boolean);
      choices(message('Are you registering for the first time or replacing an existing certificate?'),available.map(s=>s.title));return;
    }
    if(selected && /what.*(need|next)|how do i|what.*steps|how.*(sign|apply)|where.*(result|status)|did.*(submit|succeed)|has.*(submitted|approved)/.test(n) && !services.some(s=>s!==selected && s.keywords.some(k=>n.includes(k)))){
      const card=message(/status|result|submit|approve|succeed/.test(n) ? 'You can check the official result on the government portal. '+selected.steps.at(-1) : selected.steps.join(' '));
      link(card,'Open official service ↗',selected.actionUrl||selected.url);return;
    }
    if(selected && /cost|fee|long|price|time|much/.test(n)){
      const card=message('The government service page lists the current fee and processing time for your application.');
      link(card,'View official service details ↗',selected.url);return;
    }
    const exact=services.find(s=>normalize(s.title)===n);
    if(exact)return show(exact);
    if(/^(i need a document|document|certificate|i need a certificate)$/.test(n))return options('document');
    const match=services.map(s=>({s,score:Math.max(0,...s.keywords.map(k=>{const v=normalize(k);return (' '+n+' ').includes(' '+v+' ')?v.length:0}))})).sort((a,b)=>b.score-a.score);
    if(/business|start a company|register a company/.test(n)&& !/individual|sole|llp|limited|partnership/.test(n))return options('business');
    if(match[0]?.score && match[0].score!==match[1]?.score)return show(match[0].s);
    const wait=message('Finding the right service…');
    try {
      const response=await fetch('/api/ai-government',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text}),signal:AbortSignal.timeout(6500)});
      const {id}=await response.json();
      if(seq!==sequence)return;
      const service=services.find(s=>s.id===id);
      if(service)return show(service);
      if(['business','document'].includes(id))return options(id);
    }catch{}finally{wait.remove();}
    if(seq===sequence)unknown();
  }
  function begin(){
    ++sequence; selected=null;awaitingHelper=false;$('messages').replaceChildren();$('input').value='';
    $('home').hidden=true;$('chat').hidden=false;
    choices(message('What are you trying to do?'),startChoices);$('input').focus();
  }
  $('enter').onclick=begin;$('reset').onclick=begin;
  $('compose').onsubmit=e=>{e.preventDefault();respond($('input').value);};
})();
