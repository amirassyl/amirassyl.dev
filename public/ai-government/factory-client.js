(() => {
  const base = '/api/factory/runs';
  const el = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  function serviceRecord(key) {
    const official=(window.services || []).find(s=>s.id===key || s.url===key);
    if (!official) throw Error('This service is unavailable.');
    return checkService({id:official.id,title:official.title,items:official.steps,url:official.url});
  }
  function checkService(s) {
    const u = new URL(s.url);
    if (u.protocol !== 'https:' || u.username || u.password || !/(^|\.)(egov|gov)\.kz$/.test(u.hostname)) throw Error('Official source unavailable.');
    if (!Array.isArray(s.items) || !s.items.length || s.items.length > 40 || !s.items.every(x=>typeof x === 'string' && x.length <= 1200)) throw Error('Verified requirements unavailable.');
    return {id:s.id,title:String(s.title).slice(0,180), url:u.href, items:s.items};
  }
  async function api(path,token,body,key) {
    const headers = {};
    if(token) headers.Authorization='Bearer '+token;
    if(key) headers['Idempotency-Key']=key;
    if(body) headers['Content-Type']='application/json';
    const res=await fetch(path,{method:body?'POST':'GET',credentials:'omit',cache:'no-store',redirect:'error',headers,body:body && JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!res.ok) throw Error((await res.json().catch(()=>({}))).error || 'Could not connect to the factory.');
    return res;
  }
  function button(label,action) {
    const btn=el('button',label); btn.type='button'; btn.className='factory-button'; btn.onclick=action; return btn;
  }
  function validRun(r) {
    return /^[a-f0-9-]{36}$/.test(r.id) && /^[a-f0-9-]{72}$/.test(r.token) && Number.isFinite(r.start);
  }
  async function follow(panel,run,service) {
    if(!validRun(run)) throw Error('This private link is incomplete.');
    const path=base+'/'+run.id;
    const note=el('p','The SWE factory is preparing your tool.');
    note.setAttribute('role','status');
    const action=el('div',''),mail=el('div','');
    panel.replaceChildren(note,action,mail);
    function offerEmail(){
      if(mail.children.length || !panel.isConnected) return;
      const link=new URL('helper-status.html',document.baseURI);
      link.hash=new URLSearchParams({job:JSON.stringify({run,serviceId:service.id})});
      const a=el('a','Email myself a private link');
      a.href='mailto:?subject=Your%20AI%20Government%20preparation%20tool&body='+encodeURIComponent('Use this private link within 24 hours to return to your preparation tool.\n\n'+link.href);
      mail.append(a);
    }
    const timer=setTimeout(offerEmail,Math.max(0,120000-(Date.now()-run.start)));
    let revision=0;
    async function poll(){
      if (!panel.isConnected || !note.isConnected) {clearTimeout(timer);return;}
      try {
        const state=await (await api(path,run.token)).json();
        if(state.status==='failed') throw Error(state.error || 'The factory could not finish this tool.');
        if(state.status==='done'){
          clearTimeout(timer);
          const bytes=new Uint8Array(await (await api(path+'/download',run.token)).arrayBuffer());
          if(bytes.length>500000) throw Error('The tool is too large to display.');
          const files=window.fflate.unzipSync(bytes,{filter:f=>['helper.json','public/helper.json'].includes(f.name)&&f.originalSize<=30000});
          const file=Object.values(files)[0];
          if(!file) throw Error('The build did not return a displayable checklist.');
          const {order}=JSON.parse(new TextDecoder().decode(file));
          if(!Array.isArray(order)||order.length!==service.items.length||new Set(order).size!==order.length||!order.every(i=>Number.isInteger(i)&&i>=0&&i<service.items.length)) throw Error('The tool could not be verified against the official requirements.');
          window.renderChecklist(panel,{...service,items:order.map(i=>service.items[i])});
          return;
        }
        if(state.review?.status==='pending' && revision!==state.review.revision){
          revision=state.review.revision;
          const list=el('ul','');
          for(const line of [...state.review.behaviors,...state.review.assumptions]) list.append(el('li',line));
          const approve=button('Approve preparation tool',async()=>{
            approve.disabled=true;
            try {await api(path+'/review',run.token,{revision,action:'approve'});action.replaceChildren();note.textContent='Building your preparation tool…';}
            catch(e){note.textContent=e.message;approve.disabled=false;}
          });
          note.textContent='Review the proposed tool before the factory builds it.';
          action.replaceChildren(list,approve);
        } else if(state.review?.status!=='pending'){
          action.replaceChildren();note.textContent=state.status==='queued'?'Your preparation tool is queued.':'The factory is building your preparation tool…';
        }
        setTimeout(poll,2500);
      }catch(e){
        clearTimeout(timer);note.textContent=e.message;
        action.replaceChildren(button('Check build again',()=>follow(panel,run,service)));
      }
    }
    await poll();
  }
  window.buildCustomHelper=async function(panel,input){
    const key=crypto.randomUUID()+crypto.randomUUID();
    async function start(){
      panel.replaceChildren(el('p','Connecting to the SWE factory…'));
      try{
        const service=serviceRecord(input.url);
        const idea='Build a small interactive preparation checklist for '+service.title+'. Official source: '+service.url+'. Reviewed official steps: '+JSON.stringify(service.items)+'. Create public/helper.json containing {"order":[...]} with every zero-based supplied step index exactly once in practical preparation order. The hosting chat renders these steps. Include a simple accessible HTML preview using the same data. No external API, credentials, submission, or invented requirements.';
        const response=await (await api(base,null,{idea},key)).json();
        await follow(panel,{id:response.id,token:response.token,start:Date.now()},service);
      }catch(e){panel.replaceChildren(el('p',e.message),button('Try the factory again',start));}
    }
    await start();
  };
  const resume=document.getElementById('resume-helper');
  if(resume){
    try{
      const data=JSON.parse(new URLSearchParams(location.hash.slice(1)).get('job'));
      follow(resume,data.run,serviceRecord(data.serviceId)).catch(e=>resume.textContent=e.message);
    }catch {resume.textContent='Open the complete private link from your email to view the tool.';}
  }
})();
