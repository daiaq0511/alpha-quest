'use strict';
(() => {
  const GUEST = 'aq_journal_guest_v1';
  const QUESTS = [
    {id:'warmup',title:'ノンバーバルのウォーミングアップ',action:'話す前に肩の力を抜く。最初の一言を普段より少しゆっくり言ってみる。'},
    {id:'listening',title:'相手の話を最後まで聴く',action:'相手が話し切るまで待つ。返事の前に、自分が何を聴き取ったか一つ思い出す。'},
    {id:'selfcare',title:'自分のコンディションを整える',action:'外出前に自分の気分を一言にして、姿勢や身だしなみを一つだけ整える。'},
  ];
  const COUNTS = { approach_count:'Approach', open_count:'Open', ignored_count:'No Response', contact_count:'Contact Exchange', moved_count:'Next Stop', intimate_count:'Intimacy' };
  const COUNT_HELP={
    approach_count:'こちらから声をかけた回数。',
    open_count:'声かけから会話が始まった回数。声をかけて会話になったら、Approach と Open の両方に＋。',
    ignored_count:'声をかけても返答がなかった回数。',
    contact_count:'お互いに連絡先を交換した回数。電話番号やLINEなど。',
    moved_count:'お互いの同意で、別の場所へ一緒に移動した回数。',
    intimate_count:'その日に、お互いの同意のもとで親密な関係に進んだ回数。',
  };
  const countKeys = Object.keys(COUNTS);
  let memoryCounts = Object.create(null);
  const counterScope = () => mode==='guest'?'guest':(mode==='cloud'&&isMember&&user?'member:'+user.id:null);
  function countState() {
    const scope=counterScope();let saved={};
    if(scope){try { saved=JSON.parse(localStorage.getItem(GUEST+'_'+scope+'_counter')||'{}'); } catch {} }
    return Object.fromEntries(countKeys.map(k=>[k,Math.max(0,Math.min(999,Number(memoryCounts[scope]?.[k]??saved?.[k])||0))]));
  }
  function writeCounts(value) {
    const scope=counterScope();if(!scope)return;
    memoryCounts[scope]=value;try{localStorage.setItem(GUEST+'_'+scope+'_counter',JSON.stringify(value));}catch{}
  }
  const FIELDS = { action_taken: '行動：何を試した？', feeling: '感情：どんな気持ちに気づいた？', mindset_note:'マインド：その時、何を考えていた？', next_step: '次に一つだけ試すなら？' };
  const LIMIT = { action_taken: 800, feeling: 500, mindset_note: 500, next_step: 500 };
  const config = window.AQ_SUPABASE || {};
  function jwtRole(key) {
    try { return JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role; }
    catch { return null; }
  }
  function validConfig(c) {
    try { const u = new URL(c.url); return u.protocol==='https:' && /^[a-z0-9-]+\.supabase\.co$/i.test(u.hostname)
      && (u.pathname==='/'||u.pathname==='') && !u.search && !u.hash && !u.port && !u.username && !u.password
      && typeof c.publishableKey==='string' && (/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.publishableKey) || jwtRole(c.publishableKey)==='anon'); }
    catch { return false; }
  }
  function jstWeek(now=new Date()) {
    const d = new Date(now.getTime()+9*60*60*1000);
    d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
    return d.toISOString().slice(0,10);
  }
  function currentQuest() {
    const week=jstWeek(); const offset=Math.round((Date.parse(week)-Date.UTC(2026,10,30))/604800000);
    return {...QUESTS[((offset%QUESTS.length)+QUESTS.length)%QUESTS.length],week};
  }
  let client=null, mode=validConfig(config)?'starting':'guest', user=null, isMember=false, rows=[], rev=0, busy=false, notice='', draft={}, retrySave=null;
  const configured = validConfig(config);
  const redirectTo = location.origin+location.pathname;
  let latestAuthKey;
  function guestRows() {
    const raw=localStorage.getItem(GUEST);
    const parsed=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(parsed)) throw new Error('Invalid device data');
    return parsed;
  }
  function guestSave(next) { localStorage.setItem(GUEST,JSON.stringify(next)); }
  function msg(str) { notice=str; const node=document.querySelector('#aq-journal-status'); if(node)node.textContent=notice;else{const top=document.querySelector('#aq-top-feedback');if(top)top.textContent=notice;} }
  function dateLabel(s) {const d=new Date(s);return Number.isNaN(+d)?'':new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeZone:'Asia/Tokyo'}).format(d);}
  function element(tag, text, className) {const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
  function btn(label, cb, primary=false) {const b=element('button',label,primary?'primary':'');b.type='button';b.addEventListener('click',cb);return b;}
  function linkToJournal() { tab='reflection';render();const el=document.getElementById('aq-journal');el?.scrollIntoView({block:'start'});el?.focus({preventScroll:true}); }
  function repeatableCountButton(label,change,primary=false) {
    let suppressClick=false,active=null;
    const b=btn(label,e=>{
      if(e.detail!==0&&suppressClick){suppressClick=false;return;}
      change();
    },primary);
    b.classList.add('aq-repeat-control');
    b.addEventListener('contextmenu',e=>e.preventDefault());
    b.addEventListener('pointerdown',e=>{
      if(b.disabled||e.button!==0||e.isPrimary===false||active)return;
      suppressClick=false;
      const id=e.pointerId,scope=counterScope(),startX=e.clientX,startY=e.clientY;
      const listeners=new AbortController(),signal=listeners.signal;
      const stop=()=>{
        if(active!==stop)return;
        active=null;clearTimeout(timer);listeners.abort();
        if(b.hasPointerCapture?.(id))b.releasePointerCapture(id);
      };
      const tick=()=>{
        if(!b.isConnected||counterScope()!==scope||b.disabled){stop();return;}
        suppressClick=true;
        change();
        if(b.disabled)stop();
        else timer=setTimeout(tick,90);
      };
      active=stop;
      let timer=setTimeout(tick,380);
      const finish=event=>{if(event.pointerId===id)stop();};
      const cancel=event=>{if(event.pointerId===id){suppressClick=true;stop();}};
      document.addEventListener('pointerup',finish,{capture:true,signal});
      document.addEventListener('pointercancel',cancel,{capture:true,signal});
      document.addEventListener('pointermove',event=>{
        if(event.pointerId===id&&Math.hypot(event.clientX-startX,event.clientY-startY)>24)cancel(event);
      },{capture:true,signal});
      b.addEventListener('lostpointercapture',cancel,{signal});
      window.addEventListener('blur',stop,{signal});
      window.addEventListener('pagehide',stop,{signal});
      document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},{signal});
      try{b.setPointerCapture?.(id);}catch{}
    });
    return b;
  }
  function buildCounter() {
    const block=element('div',undefined,'aq-counter');
    const cells={};
    let undo=null;
    const bar=element('div',undefined,'aq-count-bar');
    const feedback=element('p',undefined,'muted');feedback.setAttribute('role','status');feedback.className='aq-count-feedback';
    const restore=btn('元に戻す',()=>{if(!undo||busy)return;writeCounts(undo);retrySave=null;undo=null;sync();feedback.textContent='カウントを元に戻しました。';});
    const reset=btn('リセット',()=>{const values=countState();if(busy||!Object.values(values).some(Boolean))return;undo=values;writeCounts(Object.fromEntries(countKeys.map(k=>[k,0])));retrySave=null;sync();feedback.textContent='保存前のカウントだけを0にしました。';});
    function sync(){
      const values=countState();
      for(const [k,c] of Object.entries(cells)){c.n.value=String(values[k]);c.minus.disabled=busy||values[k]===0;c.plus.disabled=busy||values[k]===999;}
      restore.hidden=!undo;reset.disabled=busy||!Object.values(values).some(Boolean);
    }
    function edited(){undo=null;restore.hidden=true;reset.disabled=busy||!Object.values(countState()).some(Boolean);feedback.textContent='';}
    const controls=element('div',undefined,'aq-count-bar-actions');controls.append(reset,restore);bar.append(element('h2','カウント','aq-counter-heading'));
    block.append(bar,element('p','＋・−は長押しで連続入力。数字をタップすると直接入力できます。','muted'));
    const help=element('details',undefined,'aq-counter-help');
    const summary=element('summary','？ 項目の意味');help.append(summary);
    const definitions=document.createElement('dl');
    for(const [key,label] of Object.entries(COUNTS)) {
      const name=element('dt',label);name.lang='en';
      definitions.append(name,element('dd',COUNT_HELP[key]));
    }
    help.append(definitions);
    const grid=element('div',undefined,'aq-counter-grid');
    block.append(grid,controls,feedback,help);
    for(const [k,label] of Object.entries(COUNTS)) {
      const line=element('div',undefined,'aq-counter-row');
      const name=element('span',label,'aq-counter-name');name.lang='en';
      const n=element('input',undefined,'aq-tally');n.type='text';n.inputMode='numeric';n.autocomplete='off';
      n.dataset.aqTally=k;n.value=String(countState()[k]);n.disabled=busy;n.setAttribute('aria-label',label+'：現在の件数（直接入力）');

      const change=delta=>{if(busy)return;const values=countState();values[k]=Math.min(999,Math.max(0,values[k]+delta));writeCounts(values);retrySave=null;n.value=String(values[k]);minus.disabled=values[k]===0;plus.disabled=values[k]===999;edited();};
      const minus=repeatableCountButton('−',()=>change(-1)),plus=repeatableCountButton('＋',()=>change(1),true);minus.setAttribute('aria-label',label+'を1減らす');plus.setAttribute('aria-label',label+'を1増やす');
      n.addEventListener('focus',()=>n.select());
      n.addEventListener('input',()=>{
        const values=countState();if(busy){n.value=String(values[k]);return;}
        const raw=n.value.normalize('NFKC').trim();
        if(raw&&!/^[0-9]+$/.test(raw)){n.value=String(values[k]);return;}
        values[k]=Math.min(999,Number(raw)||0);writeCounts(values);retrySave=null;
        if(raw)n.value=String(values[k]);else n.value='';
        minus.disabled=values[k]===0;plus.disabled=values[k]===999;edited();
      });
      n.addEventListener('blur',()=>n.value=String(countState()[k]));
      n.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();n.blur();}});
      minus.disabled=Number(n.value)===0||busy;plus.disabled=Number(n.value)===999||busy;
      cells[k]={n,minus,plus};line.append(name,n,minus,plus);grid.append(line);
    }
    sync();return block;
  }
  function renderCountSummary(){
    const section=element('section',undefined,'aq-count-review');section.id='aq-count-review';
    const values=countState();
    section.append(element('h4','今回のカウント'));
    const list=element('dl');
    for(const [k,label] of Object.entries(COUNTS)){
      const line=element('div',undefined,'aq-count-review-row');
      const name=element('dt',label);name.lang='en';
      line.append(name,element('dd',String(values[k])));list.append(line);
    }
    section.append(list);return section;
  }
  function authBox(section) {
    const actions=element('div',undefined,'aq-actions');
    if (mode==='guest') {
      section.append(element('p','ログインなしの記録はこのブラウザだけに保存。Googleにログインしても自動では移しません。','muted'));
      if(!configured)section.append(element('p','Googleログインは運営の接続設定後に利用できます。','muted'));
    } else if (mode==='cloud') {
      section.append(element('p',isMember?'Googleログイン中。ここに保存した記録は、このアカウント本人の画面にだけ表示されます。':'ログイン済み。記録を利用するには、運営による会員登録が必要です。','muted'));
      if(!isMember)actions.append(btn('会員状態を再確認',()=>setAccount(user)));
    } else {
      section.append(element('p',mode==='error'?'ログイン・会員情報を確認できませんでした。':'Googleアカウントを確認中…','muted'));
      if(mode==='error')actions.append(btn('再読み込み',()=>location.reload()));
    }
    section.append(actions);
  }
  const GUIDE = [
    {id:'feeling',name:'感情', title:'感情に名前をつける', prompt:'その瞬間、何を感じた？ 体の反応も一つ思い出せる？', deeper:'その気持ちは、どの瞬間に強くなった？', body:'場面を一つだけ思い出す。まず「緊張」「戸惑い」「安心」など、近い言葉を一つ選ぶ。分からなければ「胸が詰まった」のように体の反応だけ書いてもいい。', practice:'次は話す前と話した後で、気持ちを一語ずつメモする。'},
    {id:'mindset_note',name:'マインド', title:'事実と自分の解釈を分ける', prompt:'その場で実際に起きたことと、自分がそう思ったことを分けると？', deeper:'最初に浮かんだ解釈以外に、どんな見方がある？', body:'「相手は足を止めなかった」は事実。「自分は向いていない」は自分の解釈。相手の気持ちは決めつけず、自分が見聞きしたことだけを先に書く。', practice:'事実と解釈を一行ずつ。次に自分で変えられることを一つ選ぶ。'},
    {id:'action_taken',name:'行動', title:'次の一手を小さく決める', prompt:'何を試して、次は自分の行動を一つだけどう変える？', deeper:'うまくいった自分の行動を、次も再現するなら？', body:'会話が続いたかだけで判断せず、自分で選べた行動を一つ振り返る。相手が急いでいる、返事が薄い、距離を取りたそうなときは、追いかけず切り上げる。', practice:'「相手が話し終わるまで待つ」など、次回試す行動を一つだけ決める。'},
  ];
  let libraryFilter='all', openingGuide=null;
  function chooseGuide(entries) {
    const recent=entries.slice(0,5);
    if(!recent.length)return null;
    const written=axis=>recent.filter(r=>String(r[axis.id]||'').trim()).length;
    const axis=[...GUIDE].sort((a,b)=>written(a)-written(b))[0];
    return {axis, count:written(axis),total:recent.length, filled:!!String(recent[0][axis.id]||'').trim()};
  }
  function showGuide(id) {
    libraryFilter=id;openingGuide=id;tab='library';render();
    const item=document.getElementById('aq-guide-'+id);
    item?.scrollIntoView({block:'start'});item?.focus({preventScroll:true});
  }
  function guidance(listed) {
    const rec=chooseGuide(listed); const box=element('aside',undefined,'aq-guide-box');box.id='aq-next-question';
    box.append(element('h3','次の振り返り'));
    if(!rec){
      box.append(element('p','最初は一言で大丈夫。感情・マインド・行動のどれか1つだけ残してみよう。'));
      box.append(btn('資料室を見る',()=>{libraryFilter='all';openingGuide=null;tab='library';render();}));
      return box;
    }
    box.append(element('p','直近'+rec.total+'件で「'+rec.axis.name+'」を書いたのは'+rec.count+'件。書いた回数の目安で、評価ではありません。','muted'));
    box.append(element('p',rec.filled?rec.axis.deeper:rec.axis.prompt));
    box.append(btn('おすすめ：'+rec.axis.title,()=>showGuide(rec.axis.id)));
    return box;
  }
  const resourceLabels={feeling:'感情',mindset_note:'マインド',action_taken:'行動',other:'その他'};
  function safeResourceUrl(raw){
    if(!raw)return '';
    try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}
  }
  const resourceFileTypes={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
  const resourceFileLimit=3*1024*1024;
  function readResourceFile(file){
    const name=file.name.trim().replace(/[\\/\u0000-\u001f\u007f]/g,'_');
    const type=resourceFileTypes[name.split('.').pop().toLowerCase()];
    if(!type||name.length>120||file.size<8||file.size>resourceFileLimit)
      return Promise.reject(Error('PDF・PNG・JPEG・WebP（3MBまで、ファイル名120文字以内）を選んでください。'));
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(Error('ファイルを読み込めませんでした。'));
      reader.onload=()=>{
        const data=String(reader.result||'').split(',')[1]||'';
        const h=atob(data.slice(0,16));
        const match=type==='application/pdf'?h.startsWith('%PDF-'):
          type==='image/png'?h.startsWith('\x89PNG\r\n\x1a\n'):
          type==='image/jpeg'?h.startsWith('\xff\xd8\xff'):h.startsWith('RIFF')&&h.slice(8,12)==='WEBP';
        if(!match){reject(Error('ファイルの形式を確認できませんでした。別のファイルを選んでください。'));return;}
        resolve({file_name:name,file_type:type,file_data:data});
      };
      reader.readAsDataURL(file);
    });
  }
  function resourceShelves(root,shared){
    const personal=element('section',undefined,'aq-guide-box');personal.id='aq-personal-library';
    personal.append(element('h3','自分の資料'),element('p','自分で見つけたリンクや、学んだことを分類して保存できます。他のメンバーには表示されません。','muted'));
    root.append(personal);
    const cloud=mode==='cloud',n=rev,owner=user?.id,localKey=GUEST+'_resources_v1';
    const cols='id,owner_id,scope,category,title,url,notes'+(cloud?',file_name,file_type':'');
    const privateList=element('div'), sharedList=element('div');shared.append(sharedList);personal.append(privateList);
    const screenStatus=element('p',cloud?'資料を読み込み中…':'','muted');screenStatus.setAttribute('role','status');personal.append(screenStatus);
    const state={busy:false,items:[],admin:false,expandedEdit:null};
    const active=()=>n===rev;
    const belongs=r=>cloud?r.owner_id===owner:r.scope==='private';
    function createForm(scope,parent){
      const toggle=element('details',undefined,'aq-previous-detail');
      const preview=scope==='shared'?'AQ会員向けの教材を追加':'自分の資料を追加';
      toggle.append(element('summary',preview));
      const f=document.createElement('form');
      const ids=['category','title','url','notes'];
      const labels=['分類','タイトル','リンク（任意）','自分のメモ・教材の内容'];
      const controls=ids.map((k,i)=>{
        const id='aq-resource-'+scope+'-'+k;
        const name=element('label',labels[i]);name.htmlFor=id;
        const field=document.createElement(i===0?'select':i===3?'textarea':'input');field.id=id;field.name=k;
        if(i===0)for(const [value,t] of Object.entries(resourceLabels)){const opt=element('option',t);opt.value=value;field.append(opt);}
        if(i===1){field.maxLength=100;field.required=true;}
        if(i===2){field.type='url';field.placeholder='https://';field.maxLength=1000;}
        if(i===3){field.maxLength=2000;field.rows=3;}
        f.append(name,field);return field;
      });
      const fileField=document.createElement('input');fileField.type='file';fileField.id='aq-resource-'+scope+'-attachment';
      fileField.accept='.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';
      const fileLabel=element('label','ファイルを添付（任意）');fileLabel.htmlFor=fileField.id;
      const fileCurrent=element('p',undefined,'muted');fileCurrent.hidden=true;
      const removeWrap=element('label','添付を外す');removeWrap.hidden=true;
      const remove=document.createElement('input');remove.type='checkbox';remove.style.width='auto';removeWrap.prepend(remove);
      if(cloud)f.append(fileLabel,fileField,element('p','PDF・PNG・JPEG・WebP（各資料につき1ファイル、3MBまで）。','muted'),fileCurrent,removeWrap);
      else f.append(element('p','ファイル添付はAQ会員のGoogleアカウントで利用できます。','muted'));
      const b=element('button','保存','primary');b.type='submit';
      let previousFile='';
      const clearFile=()=>{fileField.value='';remove.checked=false;previousFile='';fileCurrent.hidden=true;removeWrap.hidden=true;};
      const cancel=btn('編集をやめる',()=>{editId=null;f.reset();clearFile();b.textContent='保存';cancel.hidden=true;toggle.open=false;});
      cancel.hidden=true;
      const info=element('p',undefined,'muted');info.setAttribute('role','status');
      f.append(element('p',scope==='shared'?'保存すると、AQ会員が閲覧できます。':'実名や第三者の連絡先は書かないようにしましょう。','muted'),b,cancel,info);toggle.append(f);parent.append(toggle);
      let editId=null;
      f.addEventListener('submit',async e=>{
        e.preventDefault();if(!active()||state.busy)return;
        const [category,title,raw,notes]=controls.map(x=>x.value.trim());
        const url=safeResourceUrl(raw);
        const file=cloud?fileField.files[0]:null;
        if(!title||url===null||(!url&&!notes&&!file&&(!previousFile||remove.checked))){
          info.textContent=cloud?'タイトルと、ファイル・HTTPSのリンク・メモのいずれかを入力してください。':'タイトルと、HTTPSのリンクまたはメモを入力してください。';return;
        }
        if(scope==='shared'&&!confirm('添付を含め、この教材をAQ会員に公開します。続けますか？'))return;
        const values={category,title,url,notes}, id=editId||makeId();
        state.busy=true;b.disabled=true;fileField.disabled=true;remove.disabled=true;cancel.disabled=true;
        info.textContent='保存中…';
        try{
          if(file)Object.assign(values,await readResourceFile(file));
          else if(cloud&&remove.checked)Object.assign(values,{file_name:null,file_type:null,file_data:null});
          if(!active())return;
          let rec={id,scope,...values};
          if(cloud){
            const r=editId?await client.from('aq_library_resources').update(values).eq('owner_id',owner).eq('id',id).select(cols).single():
              await client.from('aq_library_resources').insert({...rec,owner_id:owner}).select(cols).single();
            if(r.error||!r.data)throw Error('Resource not saved');rec=r.data;
          }
          const next=[rec,...state.items.filter(x=>x.id!==id)]; if(!cloud)localStorage.setItem(localKey,JSON.stringify(next));
          if(active()){state.items=next;editId=null;f.reset();clearFile();b.textContent='保存';cancel.hidden=true;info.textContent='資料を保存しました。';draw();}
        }catch(err){if(active())info.textContent=(err.message?.startsWith('PDF・')||err.message?.startsWith('ファイル'))?err.message:'保存を確認できませんでした。入力は残っています。';}
        finally{if(active()){state.busy=false;b.disabled=false;fileField.disabled=false;remove.disabled=false;cancel.disabled=false;}}
      });
      return r=>{
        if(state.busy)return;
        clearFile();editId=r.id;ids.forEach((k,i)=>controls[i].value=r[k]||'');
        if(cloud&&r.file_name){previousFile=r.file_name;fileCurrent.textContent='添付済み：'+previousFile;fileCurrent.hidden=false;removeWrap.hidden=false;}
        b.textContent='変更を保存';cancel.hidden=false;toggle.open=true;controls[1].focus();
      };
    }
    let editPrivate=null,editShared=null;
    function draw(){
      for(const [scope,list,edit] of [['shared',sharedList,editShared],['private',privateList,editPrivate]]){
        list.replaceChildren();
        const show=state.items.filter(r=>r.scope===scope&&(libraryFilter==='all'||libraryFilter===r.category));
        if(active()&&scope==='private'&&!show.length)list.append(element('p','この分類にはまだ資料がありません。','muted'));
        for(const r of show){
          const d=element('details',undefined,'aq-guide-card aq-previous-detail');
          d.append(element('summary',(resourceLabels[r.category]||'その他')+'｜'+r.title));
          if(r.notes)d.append(element('p',r.notes,'aq-note'));
          const url=safeResourceUrl(r.url);
          if(url){const link=element('a','資料を開く');link.href=url;link.target='_blank';link.rel='noopener noreferrer';d.append(link);}
          if(cloud&&r.file_name){
            const actions=element('div',undefined,'aq-actions');const result=element('span',undefined,'muted');result.setAttribute('role','status');
            const open=btn('添付をダウンロード',async()=>{
              if(open.disabled)return;open.disabled=true;result.textContent='準備中…';
              try{
                const {data,error}=await client.from('aq_library_resources').select('file_name,file_type,file_data').eq('id',r.id).single();
                if(error||!data?.file_data||!Object.values(resourceFileTypes).includes(data.file_type))throw Error();
                if(!active())return;
                const bytes=Uint8Array.from(atob(data.file_data),c=>c.charCodeAt(0));
                const obj=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
                const a=element('a');a.href=obj;a.download=data.file_name;d.append(a);a.click();a.remove();
                setTimeout(()=>URL.revokeObjectURL(obj),30000);result.textContent='';
              }catch{if(active())result.textContent='添付を取得できませんでした。';}
              finally{if(active())open.disabled=false;}
            });
            actions.append(open,result);d.append(element('p',r.file_name,'muted'),actions);
          }
          if(edit&&belongs(r))d.append(btn('編集',()=>edit(r)));
          list.append(d);
        }
      }
    }
    if(!cloud){
      try{const r=JSON.parse(localStorage.getItem(localKey)||'[]');state.items=Array.isArray(r)?r.filter(x=>x.scope==='private'):[];}catch{}
      editPrivate=createForm('private',personal);draw();
    }else (async()=>{
      try{
        const [r,a]=await Promise.all([
          client.from('aq_library_resources').select(cols).order('created_at',{ascending:false}).limit(200),
          client.from('aq_resource_admins').select('user_id').eq('user_id',owner).maybeSingle()
        ]);
        if(r.error)throw r.error;
        if(active()){
          state.items=r.data||[];state.admin=Boolean(!a.error&&a.data);screenStatus.textContent='';
          editPrivate=createForm('private',personal);
          if(state.admin)editShared=createForm('shared',shared);
          draw();
        }
      }catch{if(active())screenStatus.textContent='資料を読み込めませんでした。ページを開き直してください。';}
    })();
  }
  function library() {
    const root=element('section',undefined,'card aq-guide-box');root.append(element('h2','AQ資料室'));
    if(!(mode==='guest'||(mode==='cloud'&&isMember))){
      root.append(element('p','教材は会員のアカウントで利用できます。','muted'));
      root.append(btn('会員状態とログインを確認する',linkToJournal,true));return root;
    }
    const shared=element('section',undefined,'aq-guide-box');shared.id='aq-public-library';
    shared.append(element('h3','AQ教材'),element('p','運営が用意した教材です。','muted'));
    const group=element('div',undefined,'aq-actions');
    for(const [id,name] of [['all','すべて'],...Object.entries(resourceLabels)]){
      const b=btn(name,()=>{libraryFilter=id;openingGuide=null;render();document.querySelector('#aq-library-'+id)?.focus();},id===libraryFilter);
      b.id='aq-library-'+id;b.setAttribute('aria-pressed',String(id===libraryFilter));group.append(b);
    }
    root.append(group,shared);
    for(const axis of GUIDE.filter(g=>libraryFilter==='all'||libraryFilter===g.id)){
      const d=element('details',undefined,'aq-guide-card');d.id='aq-guide-'+axis.id;d.tabIndex=-1;d.open=openingGuide===axis.id;
      d.append(element('summary',axis.name+'｜'+axis.title),element('p',axis.body),element('p','次の練習：'+axis.practice));
      shared.append(d);
    }
    resourceShelves(root,shared);
    root.append(btn('振り返りに戻る',linkToJournal));
    return root;
  }
  function entry(row, readOnly=false) {
    const root=element('article',undefined,'aq-entry');
    root.append(element('strong',dateLabel(row.created_at)||'日付不明','aq-entry-date'));
    if(!readOnly&&Number.isFinite(+new Date(row.created_at))){
      const slot=element('div',undefined,'aq-saved-topic');slot.hidden=true;
      slot.dataset.aqTopicDay=jstDateKey(row.created_at);root.append(slot);
    }
    const savedCounts=countKeys.filter(k=>row[k]>0).map(k=>COUNTS[k]+' '+row[k]);
    if(savedCounts.length)root.append(element('p',savedCounts.join(' ／ '),'aq-count'));
    for(const [key, label] of Object.entries(FIELDS)) if(row[key])root.append(element('div',label,'aq-count'),element('p',row[key],'aq-note'));
    if(!readOnly)root.append(btn('この記録を削除',async()=>{if(!confirm('この記録を削除しますか？'))return;await deleteEntry(row.id);}));
    return root;
  }
  let historyOpen=false, historyMonth='', historyCursor=null, loadingHistory=false, deletingPeriod=false, periodNotice='';
  const historyFields='id,quest_title,action_taken,feeling,mindset_note,next_step,created_at,approach_count,open_count,ignored_count,contact_count,moved_count,intimate_count';
  const jstDateKey=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
  async function deleteHistoryPeriod(key, month, button, status){
    const valid=month?/^[0-9]{4}-[0-9]{2}$/:/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
    if(deletingPeriod||!counterScope()||!valid.test(key))return;
    const start=month?key+'-01':key;
    const dt=new Date(start+'T00:00:00Z');
    if(!Number.isFinite(+dt)||dt.toISOString().slice(0,10)!==start)return;
    const end=month?new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,1)).toISOString().slice(0,10):
      new Date(+dt+86400000).toISOString().slice(0,10);
    const lower=new Date(start+'T00:00:00+09:00').toISOString();
    const upper=new Date(end+'T00:00:00+09:00').toISOString();
    const snapshot=new Date().toISOString();
    const periodLabel=month?key.replace('-','年')+'月':dateLabel(lower);
    const n=rev,owner=user?.id,isCloud=mode==='cloud';
    const inRange=r=>{const t=+new Date(r.created_at);return t>=+new Date(lower)&&t<+new Date(upper)&&t<=+new Date(snapshot);};
    const restrict=q=>q.eq('user_id',owner).gte('created_at',lower).lt('created_at',upper).lte('created_at',snapshot);
    deletingPeriod=true;button.disabled=true;status.textContent='対象を確認中…';
    try{
      let total;
      if(isCloud){
        const r=await restrict(client.from('aq_reflections').select('id',{head:true,count:'exact'}));
        if(r.error||!Number.isInteger(r.count))throw Error('Could not verify period count');
        total=r.count;
      }else total=guestRows().filter(inRange).length;
      if(n!==rev)return;
      if(total===0){status.textContent='この期間の記録はありません。';return;}
      if(!confirm(periodLabel+'の振り返り '+total+'件を削除します。保存済みの記録を元には戻せません。削除しますか？')){status.textContent='削除はキャンセルしました。';return;}
      if(n!==rev)return;
      if(isCloud){
        const r=await restrict(client.from('aq_reflections').delete({count:'exact'}));
        if(r.error||!Number.isInteger(r.count))throw Error('Could not verify deletions');
        total=r.count;rows=rows.filter(x=>!inRange(x));
      }else guestSave(guestRows().filter(x=>!inRange(x)));
      if(n!==rev)return;
      historyOpen=true;periodNotice=total+'件の記録を削除しました。';deletingPeriod=false;render();
      if(isCloud)await refresh();
    }catch{if(n===rev)status.textContent='削除を確認できませんでした。履歴を開き直して確認してください。';}
    finally{if(n===rev){deletingPeriod=false;button.disabled=false;}}
  }
  function showSavedTopic(mount,value){
    const content=['line_1','line_2','line_3'].map(k=>typeof value?.[k]==='string'?value[k].trim():'').filter(Boolean);
    if(!content.length)return;
    const list=element('ul');for(const line of content)list.append(element('li',line));
    mount.replaceChildren(element('strong','その日のお題'),list);mount.hidden=false;
  }
  function matchTopicsToJournal(history){
    const slots=[...history.querySelectorAll('[data-aq-topic-day]')];
    if(!slots.length)return;
    if(mode==='guest'){
      for(const slot of slots)try{showSavedTopic(slot,JSON.parse(localStorage.getItem(GUEST+'_daily_topic_'+slot.dataset.aqTopicDay)||'null'));}catch{}
      return;
    }
    if(mode!=='cloud'||!isMember||!user)return;
    const n=rev,owner=user.id;
    const dates=[...new Set(slots.map(x=>x.dataset.aqTopicDay))];
    const groups=[];for(let i=0;i<dates.length;i+=64)groups.push(dates.slice(i,i+64));
    (async()=>{
      try{
        const result=await Promise.all(groups.map(g=>client.from('aq_daily_topics').select('topic_date,line_1,line_2,line_3').eq('user_id',owner).in('topic_date',g)));
        if(n!==rev||!history.isConnected)return;
        const items=new Map(result.filter(x=>!x.error).flatMap(r=>(r.data||[]).map(v=>[v.topic_date,v])));
        for(const slot of slots)showSavedTopic(slot,items.get(slot.dataset.aqTopicDay));
        if(result.some(x=>x.error))history.append(element('p','一部のお題を読み込めませんでした。','muted'));
      }catch{if(n===rev&&history.isConnected)history.append(element('p','お題を読み込めませんでした。','muted'));}
    })();
  }
  function addTopicToHistory(details,date){
    const mount=element('div',undefined,'aq-saved-topic');
    mount.hidden=true;details.append(mount);
    const keys=['line_1','line_2','line_3'];
    const n=rev,cloud=mode==='cloud',owner=user?.id;
    let loaded=false,loading=false;
    const show=value=>showSavedTopic(mount,value);
    details.addEventListener('toggle',async()=>{
      if(!details.open||n!==rev||loaded||loading)return;
      if(!cloud){
        try{show(JSON.parse(localStorage.getItem(GUEST+'_daily_topic_'+date)||'null'));}catch{}
        loaded=true;return;
      }
      loading=true;
      try{
        const r=await client.from('aq_daily_topics').select(keys.join(',')).eq('user_id',owner).eq('topic_date',date).maybeSingle();
        if(r.error)throw r.error;
        if(n===rev){mount.hidden=true;show(r.data);loaded=true;}
      }catch{if(n===rev){mount.hidden=false;mount.textContent='その日のお題を読み込めませんでした。';}}
      finally{loading=false;}
    });
  }
  function renderPastHistory(entries) {
    const section=element('details',undefined,'aq-guide-box aq-previous-detail');section.id='aq-past-history';section.open=historyOpen;
    section.append(element('summary','過去の日付を見る'));
    section.addEventListener('toggle',()=>{if(section.isConnected)historyOpen=section.open;});
    const groups=new Map();
    for(const r of entries)if(Number.isFinite(+new Date(r.created_at))) {
      const day=jstDateKey(r.created_at);
      if(!groups.has(day))groups.set(day,[]);
      groups.get(day).push(r);
    }
    const select=document.createElement('select');select.id='aq-history-month';select.append(element('option','すべての月'));
    select.firstChild.value='';
    for(const month of [...new Set([...groups.keys()].map(d=>d.slice(0,7)))].sort().reverse()){
      const opt=element('option',month.replace('-','年')+'月');opt.value=month;select.append(opt);
    }
    select.value=historyMonth;if(select.selectedIndex<0)select.value='';
    const label=element('label','月で絞り込む');label.htmlFor=select.id;section.append(label,select);
    const status=element('p',periodNotice,'muted');status.setAttribute('role','status');
    const monthDelete=btn('選んだ月の記録を削除',()=>void deleteHistoryPeriod(select.value,true,monthDelete,status));
    monthDelete.classList.add('aq-period-delete');section.append(monthDelete,status);
    const dates=element('div');section.append(dates);
    function draw(){
      dates.replaceChildren();monthDelete.hidden=!select.value;
      for(const day of [...groups.keys()].sort().reverse()){
        if(select.value&&!day.startsWith(select.value+'-'))continue;
        const list=groups.get(day);
        const detail=element('details',undefined,'aq-previous-detail');detail.append(element('summary',dateLabel(list[0].created_at)+'（'+list.length+'件）'));
        addTopicToHistory(detail,day);
        for(const r of list)detail.append(entry(r,true));
        const dayDelete=btn('この日の記録を削除',()=>void deleteHistoryPeriod(day,false,dayDelete,status));
        dayDelete.classList.add('aq-period-delete');detail.append(dayDelete);
        dates.append(detail);
      }
      if(!dates.childElementCount)dates.append(element('p','表示する記録はありません。','muted'));
    }
    select.addEventListener('change',()=>{historyMonth=select.value;draw();});draw();
    if(mode==='cloud'&&historyCursor){
      const more=btn(loadingHistory?'読み込み中…':'もっと前の記録を読み込む',()=>{historyOpen=true;void loadOlderHistory(more,info);});
      more.disabled=loadingHistory;const info=element('p',undefined,'muted');info.setAttribute('role','status');section.append(more,info);
    }
    return section;
  }
  async function loadOlderHistory(button,info){
    if(loadingHistory||!historyCursor||!client||!user||!isMember)return;
    const n=rev,owner=user.id;
    const {id,created_at:date}=historyCursor;
    if(!/^[0-9a-f-]{36}$/i.test(id)||!/^[-0-9:.TtZz+]+$/.test(date)){info.textContent='古い記録の読み込みを確認できませんでした。';return;}
    loadingHistory=true;button.disabled=true;button.textContent='読み込み中…';
    try{
      const r=await client.from('aq_reflections').select(historyFields).eq('user_id',owner)
        .or('created_at.lt.'+date+',and(created_at.eq.'+date+',id.lt.'+id+')').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);
      if(n!==rev)return;
      if(r.error)throw r.error;
      const more=r.data||[];const ids=new Set(rows.map(x=>x.id));rows=rows.concat(more.filter(x=>!ids.has(x.id)));
      historyCursor=more.length===100?more.at(-1):null;loadingHistory=false;render();
    }catch{if(n===rev){loadingHistory=false;button.disabled=false;button.textContent='もっと前の記録を読み込む';info.textContent='読み込めませんでした。もう一度お試しください。';}}
  }
  function renderDailyTopic() {
    const box=element('section',undefined,'aq-guide-box');box.id='aq-daily-topic';
    box.append(element('h4','今日のお題'),element('p','今日やることを一行ずつ。ひとつだけでも保存できます。','muted'));
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const localKey=GUEST+'_daily_topic_'+date;
    const keys=['line_1','line_2','line_3'];
    const n=rev, owner=user?.id, isCloud=mode==='cloud';
    const ownerQuery=()=>client.from('aq_daily_topics');
    const form=document.createElement('form'); const inputs=[];
    for(const [i,k] of keys.entries()) {
      const label=element('label',(i+1)+'行目');label.htmlFor='aq-topic-'+k;
      const input=document.createElement('input');input.id=label.htmlFor;input.name=k;input.type='text';input.maxLength=80;
      if(i===0)input.placeholder='例：相手が話し終わるまで待つ';
      label.className='aq-count';inputs.push(input);form.append(label,input);
    }
    const button=element('button','お題を保存','primary');button.type='submit';
    const status=element('p',undefined,'muted');status.setAttribute('role','status');
    form.append(button,status);box.append(form);
    const disable=value=>{button.disabled=value;for(const input of inputs)input.disabled=value;};
    const setValues=val=>keys.forEach((k,i)=>inputs[i].value=val?.[k]||'');
    const active=()=>n===rev;
    if(isCloud) {
      disable(true);status.textContent='お題を読み込み中…';
      (async()=>{
        try {
          const r=await ownerQuery().select(keys.join(',')).eq('user_id',owner).eq('topic_date',date).maybeSingle();
          if(r.error)throw r.error;
          if(active()){setValues(r.data);status.textContent='';disable(false);}
        } catch {if(active())status.textContent='お題を読み込めませんでした。ページを開き直してください。';}
      })();
    } else {try{setValues(JSON.parse(localStorage.getItem(localKey)||'{}'));}catch{}}
    form.addEventListener('submit',async e=>{
      e.preventDefault(); if(!active()||button.disabled)return;
      const value=Object.fromEntries(keys.map((k,i)=>[k,inputs[i].value.trim()]));
      disable(true);status.textContent='保存中…';
      try {
        if(isCloud){
          const r=await ownerQuery().upsert({user_id:owner,topic_date:date,...value},{onConflict:'user_id,topic_date'}).select(keys.join(',')).single();
          if(r.error||!r.data)throw new Error('Topic not saved');
        }else{localStorage.setItem(localKey,JSON.stringify(value));}
        if(active()){setValues(value);status.textContent=isCloud?'今日のお題を保存しました。':'このブラウザに保存しました。';}
      }catch{if(active())status.textContent='保存できませんでした。入力は残っています。';}
      finally{if(active())disable(false);}
    });
    return box;
  }
  function renderPersonalQuest(q) {
    const box=element('section',undefined,'aq-guide-box');box.id='aq-personal-quest';
    box.append(element('p','今週の課題','aq-count'));
    const headline=element('h3','自分の課題を設定');const dates=element('p',undefined,'aq-count');const body=element('p','期間と、取り組みたい内容を選べます。','aq-note'); dates.hidden=true;
    box.append(headline,dates,body);
    if(!counterScope())return box;
    const details=element('details',undefined,'aq-previous-detail');details.append(element('summary','課題と期間を変更'));
    const form=document.createElement('form');
    const n=rev,owner=user?.id, cloud=mode==='cloud', localKey=GUEST+'_personal_quest_v1';
    const keys=['starts_on','ends_on','body'], labels=['開始日','終了日','課題の内容'];
    const controls=keys.map((k,i)=>{
      const label=element('label',labels[i]);label.htmlFor='aq-quest-'+k;
      const field=document.createElement(i===2?'textarea':'input');field.id=label.htmlFor;field.name=k;field.required=true;
      if(i===2){field.maxLength=300;field.rows=2;field.placeholder='例：相手が話し終わるまで待つ';}
      else field.type='date';
      form.append(label,field);return field;
    });
    const save=element('button','課題を保存','primary');save.type='submit';const status=element('p',undefined,'muted');status.setAttribute('role','status');
    form.append(save,status);details.append(form);box.append(details);
    const endDefault=jstDateKey(new Date(Date.parse(q.week+'T00:00:00+09:00')+6*86400000));
    const apply=val=>{
      const parts=[val?.starts_on||q.week,val?.ends_on||endDefault,val?.body||''];
      controls.forEach((field,i)=>field.value=parts[i]);controls[1].min=parts[0];
      if(val?.body){headline.textContent='自分の課題';dates.hidden=false;dates.textContent=parts[0]+' 〜 '+parts[1];body.textContent=val.body;}
    };
    controls[0].addEventListener('change',()=>controls[1].min=controls[0].value);
    const disable=b=>{save.disabled=b;for(const field of controls)field.disabled=b;};
    const active=()=>n===rev;
    apply(null);
    if(cloud){
      disable(true);status.textContent='課題を読み込み中…';
      (async()=>{try{
        const r=await client.from('aq_personal_quests').select(keys.join(',')).eq('user_id',owner).maybeSingle();
        if(r.error)throw r.error;
        if(active()){apply(r.data);status.textContent='';disable(false);}
      }catch{if(active())status.textContent='課題を読み込めませんでした。ページを開き直してください。';}})();
    }else{try{apply(JSON.parse(localStorage.getItem(localKey)||'null'));}catch{}}
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!active()||save.disabled)return;
      const [starts_on,ends_on,raw]=controls.map(x=>x.value);
      const val={starts_on,ends_on,body:raw.trim()};
      if(!starts_on||!ends_on||ends_on<starts_on){status.textContent='終了日は開始日以降にしてください。';return;}
      if(!val.body){status.textContent='課題の内容を入力してください。';return;}
      disable(true);status.textContent='保存中…';
      try{
        if(cloud){
          const r=await client.from('aq_personal_quests').upsert({user_id:owner,...val},{onConflict:'user_id'}).select(keys.join(',')).single();
          if(r.error||!r.data)throw new Error('Quest not saved');
        }else localStorage.setItem(localKey,JSON.stringify(val));
        if(active()){apply(val);status.textContent='課題を保存しました。';}
      }catch{if(active())status.textContent='保存できませんでした。入力は残っています。';}
      finally{if(active())disable(false);}
    });
    return box;
  }
  const aqEditorialCategories={practice:'会話・恋愛',mind:'マインド',body:'ボディメイク',future:'将来設計',news:'お知らせ'};
  const aqSample={category:'practice',title:'今日は、相手が話し終わるまで待つ',body:'次に話す言葉を考える前に、まず相手の話を最後まで聞く。会話のあと、自分はどう感じたか一言だけ残してみよう。',topic:'相手が話し終わるまで待つ'};
  function goSection(which){tab=which;render();document.getElementById('app')?.scrollIntoView({block:'start'});}
  function buildAqEditorial(offerTopic){
    const area=element('div',undefined,'aq-editorial');
    const hero=element('section',undefined,'aq-news-card');hero.id='aq-today-feature';
    const guide=element('details',undefined,'aq-guide-box aq-previous-detail');guide.append(element('summary','過去の記事を見る'));
    const links=element('div',undefined,'aq-home-footer');
    const archive=element('div');guide.append(archive);area.append(hero);links.append(guide);
    const n=rev,owner=user?.id,member=mode==='cloud'&&isMember;
    const cols='id,category,title,body,topic,published_at,owner_id,created_at';
    const state={items:[],featured:null,extra:null,loaded:false,admin:false,busy:false};
    const active=()=>n===rev;
    const updateHero=(article,isSample=false)=>{
      const wasOpen=hero.querySelector('.aq-home-read')?.open;
      hero.replaceChildren(element('h2','今日のAQ','aq-home-eyebrow'));
      hero.append(element('p',isSample?'サンプル':(aqEditorialCategories[article.category]||'AQ')+' ・ '+dateLabel(article.published_at),'aq-editorial-tag'));
      hero.append(element('h3',article.title,'aq-editorial-title'));
      const body=article.body.trim();
      const lead=body.split(/\n\s*\n/)[0];
      const showLead=lead.length<=108;
      if(showLead&&lead)hero.append(element('p',lead,'aq-home-lead'));
      const remaining=showLead?body.slice(lead.length).trim():body;
      if(remaining||(offerTopic&&article.topic)){
        const read=element('details',undefined,'aq-home-read');read.open=Boolean(wasOpen);
        read.append(element('summary',remaining?'記事を読む':'この記事のお題を見る'));
        if(remaining)read.append(element('p',remaining,'aq-note'));
        if(offerTopic&&article.topic)read.append(btn('今日のお題に入れる',()=>offerTopic(article.topic)));
        hero.append(read);
      }
      if(isSample&&!member)hero.append(element('p','会員向け記事はログインして読めます。','aq-home-member-note'));
    };
    const list=()=>client.from('aq_news_posts');
    const renderArchive=()=>{
      const articles=state.items.filter(a=>a.published_at);
      const shown=state.extra||articles.find(a=>a.id===state.featured)||articles[0];
      updateHero(shown||aqSample,!shown);
      archive.replaceChildren();
      if(!articles.length){archive.append(element('p',member?(state.loaded?'公開した記事はまだありません。':'記事を読み込み中…'):'会員がログインすると読めます。','muted'));return;}
      for(const a of articles){
        const item=element('details',undefined,'aq-guide-card aq-previous-detail');
        item.append(element('summary',dateLabel(a.published_at)+'｜'+a.title),element('p',a.body,'aq-note'));
        if(offerTopic&&a.topic)item.append(btn('この記事のお題を使う',()=>offerTopic(a.topic)));
        archive.append(item);
      }
    };
    const editor=element('details',undefined,'aq-guide-box aq-previous-detail');
    editor.append(element('summary','運営用：記事を編集'));
    const status=element('p',undefined,'muted');status.setAttribute('role','status');
    let editorList, resetEditor=()=>{};
    const actions=(kind,a)=>btn(kind,async()=>{
      if(!active()||state.busy)return;
      const publishing=kind==='会員向けに公開',withdrawing=kind==='公開を取り下げる',feature=kind==='今日のAQに載せる';
      const question=publishing?'この記事をAQ会員が読めるようにしますか？':withdrawing?'この記事を会員向けの記事一覧から取り下げますか？':'この公開済みの記事をホームに載せますか？';
      if(!confirm(question))return;
      state.busy=true;
      try{
        if(feature){
          const r=await client.from('aq_news_feature').upsert({slot:'home',post_id:a.id},{onConflict:'slot'}).select('post_id').single();
          if(r.error||!r.data)throw Error();state.featured=a.id;state.extra=null;
        }else{
          const r=await list().update({published_at:publishing?new Date().toISOString():null}).eq('owner_id',owner).eq('id',a.id).select(cols).single();
          if(r.error||!r.data)throw Error();state.items=state.items.map(v=>v.id===a.id?r.data:v);if(withdrawing&&state.featured===a.id){state.featured=null;state.extra=null;}
        }
        if(active()){status.textContent=publishing?'会員向けに公開しました。':withdrawing?'公開を取り下げました。':'ホームに載せました。';renderArchive();renderEditorList();}
      }catch{if(active())status.textContent='変更できませんでした。もう一度お試しください。';}
      finally{if(active())state.busy=false;}
    });
    const renderEditorList=()=>{
      if(!editorList)return;
      editorList.replaceChildren();
      for(const a of state.items.filter(a=>a.owner_id===owner)){
        const r=element('article',undefined,'aq-entry');
        r.append(element('strong',a.title),element('p',a.published_at?(a.id===state.featured?'公開中・ホームに表示中':'公開中'):'下書き・非公開','aq-count'));
        r.append(btn('編集',()=>resetEditor(a)));
        if(a.published_at){r.append(actions('今日のAQに載せる',a),actions('公開を取り下げる',a));}
        else r.append(actions('会員向けに公開',a));
        editorList.append(r);
      }
    };
    const showEditor=()=>{
      const f=document.createElement('form');
      const fields=[];
      const names=['カテゴリ','タイトル','記事本文','試してほしいこと（任意）'];
      const keys=['category','title','body','topic'];
      for(let i=0;i<names.length;i++){
        const c=document.createElement(i===0?'select':i===2?'textarea':'input');c.id='aq-news-'+keys[i];
        const label=element('label',names[i]);label.htmlFor=c.id;
        if(i===0)for(const [k,name] of Object.entries(aqEditorialCategories)){const o=element('option',name);o.value=k;c.append(o);}
        else c.maxLength=[0,100,6000,80][i];
        if(i===1||i===2)c.required=true;
        if(i===2)c.rows=8;
        fields.push(c);f.append(label,c);
      }
      let edit=null;
      const save=element('button','下書きを保存','primary');save.type='submit';
      const cancel=btn('新しい記事を書く',()=>resetEditor(null));
      resetEditor=a=>{edit=a||null;f.reset();if(a)fields.forEach((c,i)=>c.value=a[keys[i]]||'');save.textContent=a?.published_at?'公開中の記事を更新':edit?'下書きを更新':'下書きを保存';};
      f.append(save,cancel,status);editorList=element('div');editor.append(f,editorList);links.insertBefore(editor,links.lastElementChild===guide?null:links.lastElementChild);
      f.addEventListener('submit',async e=>{
        e.preventDefault();if(!active()||state.busy)return;
        const [category,title,body,topic]=fields.map(x=>x.value.trim());if(!title||!body)return;
        if(edit?.published_at&&!confirm('変更後の内容がAQ会員に表示されます。更新しますか？'))return;
        const data={category,title,body,topic};state.busy=true;save.disabled=true;
        try{
          const r=edit?await list().update(data).eq('owner_id',owner).eq('id',edit.id).select(cols).single():await list().insert({...data,id:makeId(),owner_id:owner}).select(cols).single();
          if(r.error||!r.data)throw Error();
          if(active()){const published=Boolean(r.data.published_at);state.items=[r.data,...state.items.filter(a=>a.id!==r.data.id)];if(state.extra?.id===r.data.id)state.extra=r.data;status.textContent=published?'記事を更新しました。':'下書きを保存しました。まだ公開されていません。';resetEditor(null);renderArchive();renderEditorList();}
        }catch{if(active())status.textContent='保存を確認できませんでした。入力は残っています。';}
        finally{if(active()){state.busy=false;save.disabled=false;}}
      });
      renderEditorList();
    };
    renderArchive();
    if(member)(async()=>{
      try{
        const [rs,ft,adm]=await Promise.all([list().select(cols).order('created_at',{ascending:false}).limit(80),client.from('aq_news_feature').select('post_id').eq('slot','home').maybeSingle(),client.from('aq_resource_admins').select('user_id').eq('user_id',owner).maybeSingle()]);
        if(rs.error||ft.error)throw Error();
        if(!active())return;
        state.items=rs.data||[];state.featured=ft.data?.post_id||null;
        if(state.featured&&!state.items.some(a=>a.id===state.featured)){
          const older=await list().select(cols).eq('id',state.featured).maybeSingle();if(older.data?.published_at)state.extra=older.data;
        }
        if(!active())return;
        state.loaded=true;state.admin=Boolean(!adm.error&&adm.data);renderArchive();if(state.admin){showEditor();links.append(renderMemberInvite(active));}
      }catch{if(active())archive.replaceChildren(element('p','記事を読み込めませんでした。ページを開き直してください。','muted'));}
    })();
    return {area,links};
  }
  function renderMemberInvite(active) {
    const section=element('details',undefined,'aq-guide-box aq-previous-detail');
    section.append(element('summary','運営用：会員を招待'));
    const form=element('form');
    const label=element('label','招待する人のGoogleアカウント');
    const email=element('input');
    email.type='email';email.required=true;email.maxLength=254;email.id='aq-invite-email';
    email.autocomplete='off';email.autocapitalize='none';email.spellcheck=false;
    label.htmlFor=email.id;
    const submit=element('button','招待を登録','primary');submit.type='submit';
    const status=element('p',undefined,'muted');status.setAttribute('role','status');
    form.append(element('p','先に登録しておくと、相手は同じアドレスでGoogleログインした初回から会員機能を使えます。招待メールは送信しません。','muted'),label,email,submit,status);
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!active()||submit.disabled||!form.reportValidity())return;
      const value=email.value.trim().toLowerCase();
      if(!confirm(value+' をAQ会員として登録しますか？'))return;
      submit.disabled=true;email.disabled=true;status.textContent='登録中…';
      try{
        const {data,error}=await client.rpc('aq_invite_member',{invite_email:value});
        if(error||data!==true)throw Error();
        if(active()){email.value='';status.textContent='登録できました。相手には同じGoogleアカウントでログインするよう伝えてください。';}
      }catch{
        if(active())status.textContent='登録を確認できませんでした。運営アカウントでログインしているか確認して、もう一度お試しください。';
      }finally{
        if(active()){submit.disabled=false;email.disabled=false;}
      }
    });
    section.append(form);return section;
  }
  function renderJournalSection(onHome=false) {
    const s=element('section',undefined,'card aq-journal');s.id='aq-journal';s.tabIndex=-1;
    const q=currentQuest();
    if(onHome) {
      s.classList.add('aq-home');
      const topicFold=element('details',undefined,'aq-guide-box aq-previous-detail');topicFold.append(element('summary','自分の今日のお題'));
      const personal=element('details',undefined,'aq-home-disclosure');personal.append(element('summary','お題・記録を見返す'));
      const personalContent=element('div',undefined,'aq-home-disclosure-body');personal.append(personalContent);
      const topicBox=counterScope()?renderDailyTopic():null;
      const topicFeedback=element('p',undefined,'muted');topicFeedback.setAttribute('role','status');
      if(topicBox)topicFold.append(topicFeedback,topicBox);
      const offerTopic=topicBox?(text)=>{
        personal.open=true;topicFold.open=true;
        const inputs=[...topicBox.querySelectorAll('input')];const save=topicBox.querySelector('button');
        if(save.disabled){topicFeedback.textContent='お題の読み込みが終わってから、もう一度押してください。';return;}
        const input=inputs.find(i=>!i.value.trim());
        if(inputs.some(i=>i.value.trim()===text.trim()))topicFeedback.textContent='同じお題が入力済みです。';
        else if(!input)topicFeedback.textContent='3行が埋まっています。既存のお題は上書きしません。';
        else {input.value=text.slice(0,80);input.focus();topicFeedback.textContent='空いていた行に入れました。「お題を保存」で確定できます。';}
        topicFold.scrollIntoView({block:'center'});
      }:null;
      const {area:editorial,links}=buildAqEditorial(offerTopic);
      const shortcuts=element('section',undefined,'aq-home-shortcuts');
      shortcuts.setAttribute('aria-label','活動のショートカット');
      const primary=btn('カウントを開く',()=>goSection('counter'),true);primary.classList.add('aq-home-main-action');
      const secondary=element('div',undefined,'aq-home-secondary');
      secondary.append(btn('振り返りを書く',linkToJournal),btn('ゴール設定',()=>goSection('goals')));
      shortcuts.append(primary,secondary);
      s.append(editorial,shortcuts);if(topicBox)personalContent.append(topicFold);
      if(counterScope()){
        const entries=mode==='cloud'?rows:readDeviceRows();
        const latest=entries.find(r=>Number.isFinite(+new Date(r.created_at)));
        const previous=element('section',undefined,'aq-guide-box');previous.id='aq-previous';
        previous.append(element('h3','前回の振り返り'));
        if(latest){
          const details=element('details',undefined,'aq-previous-detail');
          details.append(element('summary',dateLabel(latest.created_at)));
          addTopicToHistory(details,jstDateKey(latest.created_at));
          const tally=countKeys.filter(k=>latest[k]>0).map(k=>COUNTS[k]+' '+latest[k]);
          if(tally.length)details.append(element('p',tally.join(' ／ '),'aq-count'));
          for(const [k,label] of [['action_taken','行動'],['feeling','感情'],['mindset_note','マインド'],['next_step','次に試すこと']])
            if(typeof latest[k]==='string' && latest[k].trim())details.append(element('strong',label),element('p',latest[k],'aq-note'));
          details.append(btn('記録の履歴を見る',()=>{linkToJournal();document.getElementById('aq-journal-history')?.scrollIntoView({block:'start'});}));
          previous.append(details);
        }else previous.append(element('p','記録を保存すると、ここで見返せます。','muted'));
        personalContent.append(previous,renderPastHistory(entries));
      }
      const guide=element('details',undefined,'aq-guide-box aq-previous-detail');
      guide.append(element('summary','初めての人へ：使い方とルール'),
        element('p','「今日のAQ」を読んで、試すことをひとつ選ぶ。活動中はカウント、終わったら振り返りに残す。'),
        element('p','相手の意思と境界線を尊重し、断られたらそこで切り上げる。記録に実名や連絡先を書かない。'),
        element('p','個人の記録は他の会員に表示されません。教材は資料室からいつでも読めます。','muted'),
        btn('資料室を開く',()=>goSection('library')));
      const weekly=element('details',undefined,'aq-guide-box aq-previous-detail');weekly.append(element('summary','今週の課題'),renderPersonalQuest(q));
      personalContent.append(weekly);
      links.append(guide);s.append(personal,links);
      return s;
    }
    s.append(element('h3','今日のクエスト記録'));authBox(s);
    const status=element('p',notice);status.id='aq-journal-status';status.setAttribute('role','status');s.append(status);
    if(!(mode==='guest'||(mode==='cloud'&&isMember)))return s;
    s.append(element('hr',undefined,'aq-divider'),renderCountSummary());
    const f=document.createElement('form');f.id='aq-journal-form';
    for(const [k,label] of Object.entries(FIELDS)) {
      const l=element('label',label+'（任意）');l.htmlFor='aq-'+k;
      const input=document.createElement('textarea');input.id=l.htmlFor;input.name=k;input.rows=2;input.maxLength=LIMIT[k];input.value=draft[k]||'';
      input.addEventListener('input',()=>{draft[k]=input.value;retrySave=null;});f.append(l,input);
    }
    const safe=element('p','相手の実名、連絡先などは書かないようにしましょう。','muted');
    const submit=element('button',busy?'保存中…':'記録を保存','primary');submit.type='submit';submit.disabled=busy;
    f.append(safe,submit);f.addEventListener('submit',async(e)=>{e.preventDefault();await saveEntry(q,submit);});s.append(f);
    const h=element('div',undefined,'aq-history');h.id='aq-journal-history';
    const listed=mode==='cloud'?rows:readDeviceRows();
    h.append(element('h3','記録の履歴'));if(!listed.length)h.append(element('p','保存した記録がここに並びます。','muted'));
    for(const row of listed)h.append(entry(row));
    matchTopicsToJournal(h);
    if(mode==='cloud')h.append(element('p','古い記録を追加で見るには、ホームの「過去の日付を見る」を開いてください。','aq-count'),btn('履歴を再読み込み',()=>refresh(true)));
    s.append(h);return s;
  }
  function readDeviceRows() { try{return guestRows();}catch{notice='このブラウザの記録を読み込めません。上書きはしていません。';const n=document.querySelector('#aq-journal-status');if(n)n.textContent=notice;return [];} }
  function renderGoalSettings(){
    const root=element('section',undefined,'card aq-journal');root.id='aq-goals';
    root.append(element('h2','ゴール設定'));
    const cloud=mode==='cloud',scope=counterScope(),n=rev,owner=user?.id;
    if(!scope){authBox(root);return root;}
    const key=GUEST+'_goals_v1', fields='id,kind,body,due_on,done';
    const active=()=>n===rev;
    const now=jstDateKey(new Date()), [year,month,day]=now.split('-').map(Number), current=now.slice(0,7);
    const iso=date=>date.toISOString().slice(0,10);
    const endOfMonth=iso(new Date(Date.UTC(year,month,0)));
    const plusMonths=n=>{
      const target=new Date(Date.UTC(year,month-1+n,1));
      const max=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
      target.setUTCDate(Math.min(day,max));return iso(target);
    };
    const weekly=renderPersonalQuest(currentQuest());
    weekly.firstElementChild.textContent='今週の目標';root.append(weekly);
    let items=[],busy=false,loaded=!cloud;
    const collections={};
    for(const [kind,title] of [['month','今月の目標'],['dated','期限を自分で決める目標']]){
      const section=element('section',undefined,'aq-guide-box');section.append(element('h3',title));
      const form=document.createElement('form');let due;
      if(kind==='month')section.append(element('p',current.replace('-','年')+'月末（'+endOfMonth+'）まで','aq-count'));
      else {
        const quick=document.createElement('select');quick.id='aq-goal-quick';const prompt=element('option','自分で日付を指定');prompt.value='';quick.append(prompt);
        for(const [text,offset] of [['1か月後',1],['3か月後',3],['1年後',12],['10年後',120]]){
          const o=element('option',text);o.value=String(offset);quick.append(o);
        }
        const ql=element('label','期間の目安');ql.htmlFor=quick.id;form.append(ql,quick);
        due=document.createElement('input');due.id='aq-goal-due';due.type='date';due.required=true;due.min=now;
        quick.addEventListener('change',()=>{if(quick.value)due.value=plusMonths(Number(quick.value));});
        due.addEventListener('input',()=>quick.value='');
        const dl=element('label','期限');dl.htmlFor=due.id;form.append(dl,due);
      }
      const label=element('label','目標の内容');const body=document.createElement('textarea');body.id='aq-goal-'+kind;label.htmlFor=body.id;
      body.rows=2;body.required=true;body.maxLength=300;form.append(label,body);
      const save=element('button','目標を追加','primary');save.type='submit';save.disabled=!loaded;
      const status=element('p',loaded?'':'目標を読み込み中…','muted');status.setAttribute('role','status');
      const list=element('div');form.append(save,status);section.append(form,list);root.append(section);
      collections[kind]={list,save,status};
      form.addEventListener('submit',async e=>{
        e.preventDefault();if(!active()||busy||!loaded)return;
        const due_on=due?due.value:endOfMonth, text=body.value.trim();
        if(!text||!due_on||due_on<now){status.textContent='目標と、今日以降の期限を入力してください。';return;}
        const record={id:makeId(),kind,body:text,due_on,done:false};busy=true;save.disabled=true;
        try{
          if(cloud){const r=await client.from('aq_personal_goals').insert({...record,user_id:owner}).select(fields).single();if(r.error||!r.data)throw Error('Goal not saved');items.push(r.data);}
          else{items.push(record);try{localStorage.setItem(key,JSON.stringify(items));}catch(e){items.pop();throw e;}}
          if(active()){body.value='';status.textContent='目標を追加しました。';draw();}
        }catch{if(active())status.textContent='保存できませんでした。入力は残っています。';}
        finally{if(active()){busy=false;save.disabled=false;}}
      });
    }
    function draw(){
      for(const [kind,{list,status}] of Object.entries(collections)){
        list.replaceChildren();
        const ordered=items.filter(x=>x.kind===kind).sort((a,b)=>a.due_on.localeCompare(b.due_on));
        const old=element('details',undefined,'aq-previous-detail');old.append(element('summary','以前の月の目標'));
        for(const item of ordered){
          const row=element('article',undefined,'aq-entry');row.append(element('p',item.due_on+' まで','aq-count'),element('p',item.body,'aq-note'));
          const cb=document.createElement('input');cb.type='checkbox';cb.checked=item.done;cb.className='aq-goal-done';
          const label=element('label');label.append(cb,document.createTextNode(' 達成済み'));row.append(label);
          cb.addEventListener('change',async()=>{
            if(!active()||busy){cb.checked=item.done;return;}busy=true;cb.disabled=true;const next=cb.checked;
            try{
              if(cloud){const r=await client.from('aq_personal_goals').update({done:next}).eq('user_id',owner).eq('id',item.id).select('done').single();if(r.error||!r.data)throw Error('Goal not updated');}
              const before=item.done; item.done=next;
              if(!cloud)try{localStorage.setItem(key,JSON.stringify(items));}catch(e){item.done=before;throw e;}
              if(active())status.textContent='目標を更新しました。';
            }catch{if(active()){cb.checked=item.done;status.textContent='更新を確認できませんでした。';}}
            finally{if(active()){busy=false;cb.disabled=false;}}
          });
          if(kind==='month'&&!item.due_on.startsWith(current+'-'))old.append(row);else list.append(row);
        }
        if(old.childElementCount>1)list.append(old);
      }
    }
    if(!cloud&&Array.isArray(db.goals)&&db.goals.length){
      const old=element('details',undefined,'aq-guide-box aq-previous-detail');old.append(element('summary','このブラウザに保存した以前の目標'));
      for(const g of db.goals)old.append(element('p',(g.done?'達成：':'')+(g.title||g.text||g.goal||''),'aq-note'));
      root.append(old);
    }
    if(cloud)(async()=>{try{
      const r=await client.from('aq_personal_goals').select(fields).eq('user_id',owner).order('due_on',{ascending:true});
      if(r.error)throw r.error;
      if(active()){items=r.data||[];loaded=true;for(const c of Object.values(collections)){c.save.disabled=false;c.status.textContent='';}draw();}
    }catch{if(active())for(const c of Object.values(collections))c.status.textContent='目標を読み込めませんでした。ページを開き直してください。';}})();
    else {try{const stored=JSON.parse(localStorage.getItem(key)||'[]');items=Array.isArray(stored)?stored:[];}catch{}draw();}
    return root;
  }
  function renderTopAuth(){
    const nav=document.getElementById('nav');const feedback=document.getElementById('aq-top-feedback');
    if(!nav)return;const top=element('span');top.id='aq-top-auth';nav.append(top);
    if(feedback)feedback.textContent='';
    if(user){top.append(btn('ログアウト',logout));return;}
    if(configured&&mode==='guest'){
      const loginBtn=btn('Googleでログイン',login,true);loginBtn.disabled=!client;top.append(loginBtn);
    }else if(configured&&mode==='starting')top.append(element('span','確認中…','muted'));
  }
  const previousRender=render;
  render=function() {
    const nav=document.getElementById('nav');const menuScroll=nav?.scrollLeft||0;
    previousRender();renderTopAuth();if(nav)nav.scrollLeft=menuScroll;
    const main=document.getElementById('app');
    if(tab==='home')main.prepend(renderJournalSection(true));
    if(tab==='reflection'){
      if(mode!=='guest')main.querySelector('#aq-legacy-reflections')?.remove();
      main.prepend(renderJournalSection());
    }
    if(tab==='library')main.replaceChildren(library());
    if(tab==='goals')main.replaceChildren(renderGoalSettings());
    if(tab==='counter'){
      const own=element('section',undefined,'card aq-journal');
      if(counterScope())own.append(buildCounter());
      else{own.append(element('h2','カウント'));authBox(own);}
      main.replaceChildren(own);
    }
  };
  async function refresh(showNotice=false) {
    if(!client||!user||!isMember)return;
    const n=rev, owner=user.id;
    try {
      const ret=await client.from('aq_reflections').select(historyFields).eq('user_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);
      if(n!==rev||user?.id!==owner)return;
      if(ret.error)throw ret.error;
      rows=ret.data||[];historyCursor=rows.length===100?rows.at(-1):null;if(showNotice)notice='履歴を更新しました。';render();
    } catch {if(n===rev){msg('履歴の取得に失敗しました。時間を置いて再読み込みしてください。');}}
  }
  async function setAccount(next) {
    const n=++rev;user=next||null;isMember=false;rows=[];historyCursor=null;historyMonth='';historyOpen=false;loadingHistory=false;deletingPeriod=false;periodNotice='';busy=false;notice='';draft={};retrySave=null;libraryFilter='all';openingGuide=null;
    if(!user){mode='guest';render();return;}
    mode='starting';render();
    try {
      const email=(user.email||'').trim().toLowerCase();
      if(!email){mode='cloud';render();return;}
      const r=await client.from('aq_member_emails').select('email').eq('email',email).maybeSingle();
      if(n!==rev)return;
      if(r.error)throw r.error;
      isMember=Boolean(r.data);mode='cloud';render();
      if(isMember)await refresh();
    } catch {if(n===rev){mode='error';notice='会員登録の確認に失敗しました。';render();}}
  }
  function makeId() {
    if(globalThis.crypto?.randomUUID)return crypto.randomUUID();
    return globalThis.crypto?.getRandomValues ? Array.from(crypto.getRandomValues(new Uint32Array(4)), n=>n.toString(16).padStart(8,'0')).join('') : Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  }
  async function saveEntry(quest, submit) {
    if(busy)return;
    const fields=Object.fromEntries(Object.keys(FIELDS).map(k=>[k,String(draft[k]||'').trim()]));
    const counts=countState();
    if(!Object.values(fields).some(Boolean)&&!Object.values(counts).some(n=>n>0)){msg('カウンターを1つ増やすか、振り返りを書いてください。');return;}
    if(Object.entries(fields).some(([k,v])=>v.length>LIMIT[k])){msg('入力が長すぎます。短くして再試行してください。');return;}
    const n=rev, owner=user?.id, targetMode=mode;
    if(targetMode!=='guest'&&!(targetMode==='cloud'&&isMember&&owner))return;
    const record={id:retrySave||makeId(),quest_id:quest.id,quest_title:'自由記録',week_start:quest.week,...fields,...counts};
    retrySave=record.id;busy=true;submit.disabled=true;submit.textContent='保存中…';msg('');
    try {
      if(targetMode==='guest') {
        const entries=guestRows();if(!entries.some(x=>x.id===record.id))guestSave([{...record,created_at:new Date().toISOString()},...entries]);
      } else {
        const ret=await client.from('aq_reflections').insert({...record,user_id:owner}).select('id,quest_title,action_taken,feeling,mindset_note,next_step,created_at,approach_count,open_count,ignored_count,contact_count,moved_count,intimate_count').single();
        if(n!==rev)return;
        if(ret.error?.code==='23505') {
          const check=await client.from('aq_reflections').select('id').eq('id',record.id).eq('user_id',owner).maybeSingle();
          if(n!==rev)return;if(check.error||!check.data)throw new Error('Unconfirmed duplicate');
        } else if(ret.error)throw ret.error;
        if(ret.data)rows=[ret.data,...rows.filter(x=>x.id!==ret.data.id)].slice();
      }
      if(n!==rev)return;
      draft={};retrySave=null;writeCounts(Object.fromEntries(countKeys.map(k=>[k,0])));notice=targetMode==='guest'?'このブラウザに保存しました。':'非公開の記録として保存しました。';
      busy=false;render();
      if(targetMode==='cloud'&&!rows.some(x=>x.id===record.id))await refresh();
    } catch {
      if(n===rev){busy=false;submit.disabled=false;submit.textContent='記録を保存';msg('保存を確認できませんでした。入力は残っています。もう一度お試しください。');}
    }
  }
  async function deleteEntry(id) {
    const n=rev, owner=user?.id, targetMode=mode;
    try {
      if(targetMode==='guest')guestSave(guestRows().filter(x=>x.id!==id));
      else if(targetMode==='cloud'&&isMember&&owner) {
        const r=await client.from('aq_reflections').delete().eq('id',id).eq('user_id',owner).select('id');
        if(n!==rev)return;
        if(r.error||!r.data?.length)throw new Error('No delete confirmed');
        rows=rows.filter(x=>x.id!==id);
      } else return;
      if(n===rev){notice='記録を削除しました。';render();}
    } catch {if(n===rev)msg('削除を確認できませんでした。');}
  }
  async function login() {
    if(!client)return;
    try {
      const r=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo}});
      if(r.error)throw r.error;
    } catch {msg('Googleログインを開始できませんでした。もう一度お試しください。');}
  }
  async function logout() {
    try {const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;}
    catch {msg('ログアウトできませんでした。もう一度お試しください。');}
  }
  function init() {
    if(!configured){render();return;}
    try {
      if(!window.supabase?.createClient)throw Error('SDK unavailable');
      client=window.supabase.createClient(config.url,config.publishableKey,{auth:{flowType:'pkce',detectSessionInUrl:true,storageKey:'aq-auth-session-v1'}});
      client.auth.onAuthStateChange((_event,session)=>{
        const next=session?.user||null;const key=next?.id||'signed-out';
        if(key===latestAuthKey)return;latestAuthKey=key;
        setTimeout(()=>{if(key===latestAuthKey)void setAccount(next);},0);
      });
      const flags=new URLSearchParams(location.search);const hash=new URLSearchParams(location.hash.slice(1));
      if(flags.has('code')||flags.has('error')||hash.has('error')){
        tab='reflection';
        if(flags.has('error')||hash.has('error'))setTimeout(()=>{msg('Googleログインを完了できませんでした。もう一度お試しください。');},300);
      }
      render();
    } catch {mode='error';notice='Googleログインを読み込めませんでした。';render();}
  }
  init();
})();
