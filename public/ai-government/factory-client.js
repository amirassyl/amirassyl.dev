(() => {
  const base = '/api/factory/runs';
  const el = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  function serviceRecord(key) {
    const official=(window.services || []).find(s=>s.id===key || s.url===key);
    if (!official) throw Error('This service is unavailable.');
    return checkService({id:official.id,title:official.title,items:official.steps,url:official.url,preparation:official.preparation});
  }
  function checkService(s) {
    const u = new URL(s.url);
    if (u.protocol !== 'https:' || u.username || u.password || !/(^|\.)(egov|gov)\.kz$/.test(u.hostname)) throw Error('Official source unavailable.');
    if (!Array.isArray(s.items) || !s.items.length || s.items.length > 40 || !s.items.every(x=>typeof x === 'string' && x.length <= 1200)) throw Error('Verified requirements unavailable.');
    return {id:s.id,title:String(s.title).slice(0,180), url:u.href, items:s.items,preparation:s.preparation};
  }
  async function api(path,token,body,key) {
    const headers = {};
    if(token) headers.Authorization='Bearer '+token;
    if(key) headers['Idempotency-Key']=key;
    if(body) headers['Content-Type']='application/json';
    const res=await fetch(path,{method:body?'POST':'GET',credentials:'omit',cache:'no-store',redirect:'error',headers,body:body && JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!res.ok){
      const message=(await res.json().catch(()=>({}))).error || 'Could not connect to the factory.';
      throw Object.assign(Error(message),{status:res.status});
    }
    return res;
  }
  function button(label,action) {
    const btn=el('button',label); btn.type='button'; btn.className='factory-button'; btn.onclick=action; return btn;
  }
  function validRun(r) {
    return /^[a-f0-9-]{36}$/.test(r.id) && /^[a-f0-9-]{72}$/.test(r.token) && Number.isFinite(r.start);
  }
  function previewPath(value,runId){
    if(typeof value!=='string') return null;
    const match=/^\/api\/helper-preview\/([a-f0-9-]{36})\/\d+\.[a-f0-9]{64}\/index\.html$/.exec(value);
    return match && match[1]===runId ? value : null;
  }
  async function downloadLink(bytes,service){
    if(bytes.length>500000) throw Error('The tool is too large to download.');
    const reader=new FileReader();
    const link=el('a','Download your helper');
    link.download=service.id+'-helper.zip';
    link.href=await new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(Error('Could not prepare the download.'));
      reader.readAsDataURL(new Blob([bytes],{type:'application/zip'}));
    });
    return link;
  }
  const previewFrames=new WeakMap();
  window.addEventListener('message',event=>{
    if(event.origin!=='null' || event.data?.type!=='helper-content-height') return;
    const frame=previewFrames.get(event.source);
    const height=event.data.height;
    if(!frame?.isConnected || frame.contentWindow!==event.source || !Number.isFinite(height) || height<=0) return;
    // Include the frame borders. CSS caps tall apps so their contents can scroll.
    frame.style.height=(Math.min(4096,Math.ceil(height))+2)+'px';
  });
  function showPreview(panel,src,service,getDownload){
    const frame=document.createElement('iframe');
    frame.title='Custom helper for '+service.title;
    frame.className='helper-frame';
    frame.setAttribute('sandbox','allow-scripts allow-forms');
    frame.referrerPolicy='no-referrer';
    frame.src=src;
    panel.classList.add('helper-release');
    panel.replaceChildren(frame);
    if(frame.contentWindow) previewFrames.set(frame.contentWindow,frame);
    window.attachHelperStorage?.(frame,src);
    if(getDownload){
      const status=el('p','');
      status.setAttribute('role','status');
      const download=button('Download a ZIP copy',async()=>{
        download.disabled=true;status.textContent='Preparing your download…';
        try {
          const link=await downloadLink(await getDownload(),service);
          link.click();
          status.textContent='Unzip the download and open index.html in your browser.';
        } catch(error) {
          status.textContent=error.message;
        } finally {
          download.disabled=false;
        }
      });
      download.className='helper-download';
      panel.append(download,status);
    }
  }
  async function showRelease(panel,bytes,service,preview) {
    if(bytes.length>500000) throw Error('The tool is too large to display.');
    const files=window.fflate.unzipSync(bytes,{filter:f=>
      (f.name==='index.html' && f.originalSize<=3*1024*1024) ||
      (['helper.json','public/helper.json'].includes(f.name) && f.originalSize<=30000)
    });
    const decoder=new TextDecoder();
    let order;
    try {order=JSON.parse(decoder.decode(files['helper.json'] || files['public/helper.json'])).order;}
    catch { /* Most releases are standalone apps. */ }
    const legacy=Array.isArray(order) && order.length===service.items.length &&
      new Set(order).size===order.length && order.every(i=>Number.isInteger(i) && i>=0 && i<service.items.length);
    if(!legacy && preview){
      showPreview(panel,preview,service,()=>bytes);
      return;
    }
    if(!files['index.html'] && !legacy) throw Error('The build did not include an app to open.');
    const link=await downloadLink(bytes,service);
    link.className='service-link';
    panel.replaceChildren();
    if(legacy){
      window.renderChecklist(panel,{...service,items:order.map(i=>service.items[i])});
    } else {
      // Keep generated markup inert. Only plain text enters the guide.
      const template=document.createElement('template');
      template.innerHTML=decoder.decode(files['index.html']);
      const heading=(template.content.querySelector('h1') || template.content.querySelector('title'))?.textContent?.trim();
      panel.append(el('h3',heading?.slice(0,140) || 'Your custom helper is ready'));
      const description=template.content.querySelector('main p,body p,p')?.textContent?.trim();
      if(description) panel.append(el('p',description.slice(0,360)));
    }
    panel.append(link,el('p','Unzip the download and open index.html in your browser to use the helper.'));
  }
  function editRequest(panel,service,request=''){
    const form=el('form',''),label=el('label','What would you like your new helper to do?');
    const field=el('input','');field.type='text';field.required=true;field.maxLength=500;field.value=request;label.append(field);
    const submit=el('button','Build helper');submit.type='submit';form.append(label,submit);
    form.onsubmit=event=>{
      event.preventDefault();
      if(field.value.trim()) window.buildCustomHelper(panel,service,field.value.trim());
    };
    panel.replaceChildren(form);field.focus();
  }
  async function follow(panel,run,service,request) {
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
    function finishedWithError(message){
      clearTimeout(timer);
      note.textContent=message;
      mail.replaceChildren();
      action.replaceChildren();
      if(request) action.append(button('Start a new build',()=>window.buildCustomHelper(panel,service,request)));
      action.append(button(request?'Edit request':'Describe a new helper',()=>editRequest(panel,service,request)));
    }
    let revision=0;
    async function poll(){
      if (!panel.isConnected || !note.isConnected) {clearTimeout(timer);return;}
      try {
        const state=await (await api(path+'?view=chat',run.token)).json();
        if(state.status==='failed'){
          finishedWithError(state.error || 'The factory could not finish this tool.');
          return;
        }
        if(state.status==='done'){
          clearTimeout(timer);
          const preview=previewPath(state.previewUrl,run.id);
          const getDownload=async()=>new Uint8Array(await (await api(path+'/download',run.token)).arrayBuffer());
          if(preview && (!state.legacyChecklist || state.download===false)){
            showPreview(panel,preview,service,state.download===false?null:getDownload);
            return;
          }
          if(state.download===false){
            finishedWithError('The factory finished without a downloadable helper.');
            return;
          }
          const bytes=await getDownload();
          try {await showRelease(panel,bytes,service,preview);}
          catch {finishedWithError('The factory returned a helper archive that could not be opened.');}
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
        if(e.status===404 || e.status===410){
          finishedWithError('This build or its download is no longer available.');
          return;
        }
        clearTimeout(timer);note.textContent=e.message;
        action.replaceChildren(button('Check build again',()=>follow(panel,run,service,request)));
      }
    }
    await poll();
  }
  window.buildCustomHelper=async function(panel,input,request){
    const key=crypto.randomUUID()+crypto.randomUUID();
    async function start(){
      panel.replaceChildren(el('p','Connecting to the SWE factory…'));
      try{
        const service=serviceRecord(input.url);
        const idea='An offline personal preparation tool for “'+service.title+'”. '
          +'Requested tool: '+request+'. Relevant preparation topics: '+service.preparation
          +' It is an offline tool embedded in a narrow service-guide chat that can also open directly from a downloaded folder. Any estimates use values supplied by the user. '
          +'Use a compact, single-column layout with one clear visual focus on the main action or result. '
          +'Use forest-green ink on warm white, a readable serif heading, simple sans-serif labels, and generous spacing between controls. '
          +'Inputs, results and visible keyboard focus should fit a phone screen.';
        const response=await (await api(base,null,{idea,surface:'ai-government-chat'},key)).json();
        await follow(panel,{id:response.id,token:response.token,start:Date.now()},service,request);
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
