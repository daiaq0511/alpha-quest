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
    intimate_count:'その日に、お互いの同意のもとで性的な関係があった回数。',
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
  function msg(str) { notice=str; const node=document.querySelector('#aq-journal-status'); if(node)node.textContent=notice; }
  function dateLabel(s) {const d=new Date(s);return Number.isNaN(+d)?'':new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeZone:'Asia/Tokyo'}).format(d);}
  function element(tag, text, className) {const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
  function btn(label, cb, primary=false) {const b=element('button',label,primary?'primary':'');b.type='button';b.addEventListener('click',cb);return b;}
  function linkToJournal() { tab='reflection';render();const el=document.getElementById('aq-journal');el?.scrollIntoView({block:'start'});el?.focus({preventScroll:true}); }
  function buildCounter() {
    const block=element('div',undefined,'aq-counter');
    block.append(element('p','セッションカウンター','aq-counter-heading'));
    const help=element('details',undefined,'aq-counter-help');
    const summary=element('summary','？ 項目の意味');help.append(summary);
    const definitions=document.createElement('dl');
    for(const [key,label] of Object.entries(COUNTS)) {
      const name=element('dt',label);name.lang='en';
      definitions.append(name,element('dd',COUNT_HELP[key]));
    }
    help.append(definitions);block.append(help);
    for(const [k,label] of Object.entries(COUNTS)) {
      const line=element('div',undefined,'aq-counter-row');
      const name=element('span',label,'aq-counter-name');name.lang='en';
      const n=element('output',String(countState()[k]),'aq-tally');n.setAttribute('aria-label',label+'：現在の件数');
      const change=delta=>{if(busy)return;const values=countState();values[k]=Math.min(999,Math.max(0,values[k]+delta));writeCounts(values);retrySave=null;n.value=String(values[k]);minus.disabled=values[k]===0;plus.disabled=values[k]===999;};
      const minus=btn('−',()=>change(-1)),plus=btn('＋',()=>change(1),true);minus.setAttribute('aria-label',label+'を1減らす');plus.setAttribute('aria-label',label+'を1増やす');
      minus.disabled=Number(n.value)===0||busy;plus.disabled=Number(n.value)===999||busy;
      line.append(name,minus,n,plus);block.append(line);
    }
    return block;
  }
  function authBox(section) {
    const actions=element('div',undefined,'aq-actions');
    if (mode==='guest') {
      section.append(element('p','ログインなしの記録はこのブラウザだけに保存。Googleにログインしても自動では移しません。','muted'));
      const b=btn('Googleでログイン',login,true); b.disabled=!client; actions.append(b);
      if(!configured)section.append(element('p','Googleログインは運営の接続設定後に利用できます。','muted'));
    } else if (mode==='cloud') {
      section.append(element('p',isMember?'Googleログイン中。ここに保存した記録は、このアカウント本人の画面にだけ表示されます。':'ログイン済み。記録を利用するには、運営による会員登録が必要です。','muted'));
      actions.append(btn('ログアウト',logout));
      if(!isMember)actions.append(btn('会員状態を再確認',()=>setAccount(user)));
    } else {
      section.append(element('p',mode==='error'?'ログイン・会員情報を確認できませんでした。':'Googleアカウントを確認中…','muted'));
      if(mode==='error')actions.append(btn('再読み込み',()=>location.reload()));
      if(mode==='error'&&user)actions.append(btn('ログアウト',logout));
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
  function library() {
    const root=element('section',undefined,'card aq-guide-box');root.append(element('h2','AQ資料室'));
    if(!(mode==='guest'||(mode==='cloud'&&isMember))){
      root.append(element('p','教材は会員のアカウントで利用できます。','muted'));
      root.append(btn('会員状態とログインを確認する',linkToJournal,true));return root;
    }
    root.append(element('p','試作用のAQミニ教材。感情・マインド・行動から、いつでも読み返せます。','muted'));
    const group=element('div',undefined,'aq-actions');
    for(const [id,name] of [['all','すべて'],...GUIDE.map(g=>[g.id,g.name])]){
      const b=btn(name,()=>{libraryFilter=id;openingGuide=null;render();document.querySelector('#aq-library-'+id)?.focus();},id===libraryFilter);
      b.id='aq-library-'+id;b.setAttribute('aria-pressed',String(id===libraryFilter));group.append(b);
    }
    root.append(group,btn('振り返りに戻る',linkToJournal));
    for(const axis of GUIDE.filter(g=>libraryFilter==='all'||libraryFilter===g.id)){
      const d=element('details',undefined,'aq-guide-card');d.id='aq-guide-'+axis.id;d.tabIndex=-1;d.open=openingGuide===axis.id;
      d.append(element('summary',axis.name+'｜'+axis.title),element('p',axis.body),element('p','次の練習：'+axis.practice));
      root.append(d);
    }
    return root;
  }
  function entry(row) {
    const root=element('article',undefined,'aq-entry');
    root.append(element('strong',row.quest_title||'自由記録'), element('p',dateLabel(row.created_at),'aq-count'));
    const savedCounts=countKeys.filter(k=>row[k]>0).map(k=>COUNTS[k]+' '+row[k]);
    if(savedCounts.length)root.append(element('p',savedCounts.join(' ／ '),'aq-count'));
    for(const [key, label] of Object.entries(FIELDS)) if(row[key])root.append(element('div',label,'aq-count'),element('p',row[key],'aq-note'));
    root.append(btn('この記録を削除',async()=>{if(!confirm('この記録を削除しますか？'))return;await deleteEntry(row.id);}));
    return root;
  }
  function renderJournalSection(onHome=false) {
    const s=element('section',undefined,'card aq-journal');s.id='aq-journal';s.tabIndex=-1;
    const q=currentQuest();
    if(onHome) {
      s.append(element('h3','今日の記録'),element('p',dateLabel(new Date()),'aq-count'),
        element('p','今日の回数や、気づいたことを一つ。数字だけでも記録できます。','muted'));
      if(counterScope())s.append(buildCounter());
      s.append(btn('記録・振り返りへ',linkToJournal,true));
      if(counterScope()){
        const entries=mode==='cloud'?rows:readDeviceRows();
        const jstDay=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
        const today=jstDay(new Date());
        const forToday=entries.filter(r=>Number.isFinite(+new Date(r.created_at)) && jstDay(r.created_at)===today);
        const memoKeys=['action_taken','feeling','mindset_note','next_step'];
        const memoText=r=>memoKeys.map(k=>typeof r[k]==='string'?r[k].trim().replace(/\s+/g,' '):'').find(Boolean)||'';
        const currentMemo=forToday.find(r=>memoText(r));
        const todayMemo=element('section',undefined,'aq-guide-box');todayMemo.id='aq-today-memo';
        todayMemo.append(element('h4','今日のひとこと'));
        if(currentMemo){
          const chars=Array.from(memoText(currentMemo));
          todayMemo.append(element('p',chars.length>90?chars.slice(0,90).join('')+'…':chars.join(''),'aq-note'));
        }else{
          todayMemo.append(element('p',forToday.length?'今日は回数のみ保存済み。文章のメモはまだありません。':'今日まだメモはありません。「記録・振り返りへ」から書くとここに出ます。','muted'));
        }
        s.append(todayMemo);
        const earlier=entries.find(r=>Number.isFinite(+new Date(r.created_at)) && jstDay(r.created_at)<today);
        const previous=element('section',undefined,'aq-guide-box');previous.id='aq-previous';
        previous.append(element('h3','前回の振り返り'));
        if(earlier){
          previous.append(element('p',dateLabel(earlier.created_at),'aq-count'));
          if(earlier.next_step)previous.append(element('strong','次に試すこと'),element('p',earlier.next_step,'aq-note'));
          const tally=countKeys.filter(k=>earlier[k]>0).map(k=>COUNTS[k]+' '+earlier[k]);
          if(tally.length)previous.append(element('p',tally.join(' ／ '),'aq-count'));
          for(const [k,label] of [['feeling','感情'],['mindset_note','マインド'],['action_taken','行動']])
            if(earlier[k])previous.append(element('strong',label),element('p',earlier[k],'aq-note'));
          previous.append(btn('記録の履歴を見る',()=>{linkToJournal();document.getElementById('aq-journal-history')?.scrollIntoView({block:'start'});}));
        }else previous.append(element('p','今日より前の記録はまだありません。記録が増えると、ここで前回の結果を確認できます。','muted'));
        s.append(previous);
      }
      const weekly=element('section',undefined,'aq-guide-box');
      weekly.append(element('h3','今週のクエスト'),element('p',q.week+'（月）から','aq-count'),element('p',q.title),element('p',q.action,'muted'));s.append(weekly);
      return s;
    }
    s.append(element('h3','30秒のクエスト記録'));authBox(s);
    const status=element('p',notice);status.id='aq-journal-status';status.setAttribute('role','status');s.append(status);
    if(!(mode==='guest'||(mode==='cloud'&&isMember)))return s;
    s.append(element('hr',undefined,'aq-divider'),element('strong',q.title),element('p',q.action,'muted'),buildCounter());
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
    s.append(guidance(listed));
    h.append(element('h3','記録の履歴'));if(!listed.length)h.append(element('p','保存した記録がここに並びます。','muted'));
    for(const row of listed)h.append(entry(row));
    if(mode==='cloud')h.append(element('p','直近100件。必要なら「履歴を再読み込み」で更新できます。','aq-count'),btn('履歴を再読み込み',()=>refresh(true)));
    s.append(h);return s;
  }
  function readDeviceRows() { try{return guestRows();}catch{notice='このブラウザの記録を読み込めません。上書きはしていません。';const n=document.querySelector('#aq-journal-status');if(n)n.textContent=notice;return [];} }
  const previousRender=render;
  render=function() {
    previousRender();
    const main=document.getElementById('app');
    if(tab==='home')main.prepend(renderJournalSection(true));
    if(tab==='reflection')main.prepend(renderJournalSection());
    if(tab==='library')main.replaceChildren(library());
  };
  async function refresh(showNotice=false) {
    if(!client||!user||!isMember)return;
    const n=rev, owner=user.id;
    try {
      const ret=await client.from('aq_reflections').select('id,quest_title,action_taken,feeling,mindset_note,next_step,created_at,approach_count,open_count,ignored_count,contact_count,moved_count,intimate_count').eq('user_id',owner).order('created_at',{ascending:false}).limit(100);
      if(n!==rev||user?.id!==owner)return;
      if(ret.error)throw ret.error;
      rows=ret.data||[];if(showNotice)notice='履歴を更新しました。';render();
    } catch {if(n===rev){msg('履歴の取得に失敗しました。時間を置いて再読み込みしてください。');}}
  }
  async function setAccount(next) {
    const n=++rev;user=next||null;isMember=false;rows=[];busy=false;notice='';draft={};retrySave=null;libraryFilter='all';openingGuide=null;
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
    const record={id:retrySave||makeId(),quest_id:quest.id,quest_title:quest.title,week_start:quest.week,...fields,...counts};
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
        if(ret.data)rows=[ret.data,...rows.filter(x=>x.id!==ret.data.id)].slice(0,100);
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
