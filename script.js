/* filepath: /Users/nivshipony/setall-demo/script.js */
(function(){
  // Simple in-memory model: 10-cell array and a global object
  const N = 10;
  const cellsEl = document.getElementById('cells');
  const globalEl = document.getElementById('global');
  const outEl = document.getElementById('out');
  const oplogEl = document.getElementById('oplog');

  const cmdInput = document.getElementById('cmd');
  const cmdSubmit = document.getElementById('cmd-submit');
  const cmdClear = document.getElementById('cmd-clear');
  const addBugsBtn = document.getElementById('add-bugs');
  const revealBugsBtn = document.getElementById('reveal-bugs');
  const resetSoftwareBtn = document.getElementById('reset-software');

  // model
  let globalState = { value: null, version: 0 };
  let localState = Array.from({length:N}).map(()=>({value: undefined, version: 0}));
  let versionCounter = 0; // shared monotonic counter to enforce recency
  // saved-bug records
  let bugCounter = 0;
  const bugRecords = {}; // id -> { id, logs, ts }
  // bug management
  const activeBugs = new Set();
  const BUG_DESCRIPTIONS = {
    A: 'A: After setAll then set — get still returns the setAll value (local set ignored).',
    B: 'B: On Clear — everything is cleared except the setAll object (setAll survives).',
    C: 'C: If set then setAll — get returns the local set value instead of the setAll (setAll does not win).'
  };

  function renderCells(){
    cellsEl.innerHTML = '';
    for(let i=0;i<N;i++){
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('role','listitem');
      const valDiv = document.createElement('div');
      valDiv.className = 'value mono';
      const ls = localState[i];
      const display = ls.value === undefined ? '—' : JSON.stringify(ls.value);
      valDiv.textContent = `${display}`;
      const idx = document.createElement('div');
      idx.className = 'idx';
      idx.textContent = `i: ${i} (v${ls.version})`;
      cell.appendChild(valDiv);
      cell.appendChild(idx);
      cellsEl.appendChild(cell);
    }
  }

  function renderGlobal(){
    globalEl.textContent = `{ value: ${globalState.value===null?'—':JSON.stringify(globalState.value)} , version: v${globalState.version} }`;
  }

  function appendLog(text){
    const li = document.createElement('li');
    li.textContent = text;
    oplogEl.insertBefore(li, oplogEl.firstChild);
  }

  function renderBugCards(){
    // render tabs at the bottom container (bug-tabs)
    const container = document.getElementById('bug-tabs') || document.getElementById('bug-cards');
    if(!container) return;
    container.innerHTML = '';
    Object.keys(bugRecords).sort((a,b)=>Number(a)-Number(b)).forEach(id=>{
      const rec = bugRecords[id];
      // wrapper allows separate open and delete controls
      const wrap = document.createElement('div');
      wrap.className = 'bug-tab-wrap';

      const openBtn = document.createElement('button');
      openBtn.className = 'bug-tab';
      openBtn.type = 'button';
      openBtn.textContent = `Bug #${rec.id}`;
      openBtn.title = `Saved at ${new Date(rec.ts).toLocaleString()}`;
      openBtn.addEventListener('click', function(){ showBug(rec.id); });

      const delBtn = document.createElement('button');
      delBtn.className = 'bug-tab-del';
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', `Delete bug ${rec.id}`);
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', function(e){ e.stopPropagation(); deleteBug(rec.id); });

      wrap.appendChild(openBtn);
      wrap.appendChild(delBtn);
      container.appendChild(wrap);
    });
  }

  let currentModalBugId = null;

  function deleteBug(id){
    if(!bugRecords[id]) return false;
    delete bugRecords[id];
    // if the modal is currently showing this bug, close it
    if(currentModalBugId === id) closeBugModal();
    renderBugCards();
    return true;
  }

  function saveBug(){
    // snapshot current oplog entries (chronological order oldest->newest)
    const items = Array.from(oplogEl.querySelectorAll('li')).map(li=>li.textContent);
    const logs = items.slice().reverse();
    bugCounter++;
    bugRecords[bugCounter] = { id: bugCounter, logs: logs, ts: Date.now() };
    // create bottom tab for the saved bug (do not append a saved message to oplog)
    renderBugCards();
    return bugCounter;
  }

  function showBug(id){
    const rec = bugRecords[id];
    if(!rec) return;
    const modal = document.getElementById('bug-modal');
    const title = document.getElementById('bug-modal-title');
    const pre = document.getElementById('bug-modal-logs');
    title.textContent = `Bug #${rec.id} — saved ${new Date(rec.ts).toLocaleString()}`;
    pre.textContent = rec.logs.join('\n');
    currentModalBugId = id;
    modal.setAttribute('aria-hidden','false');
    modal.classList.add('show');
  }

  function closeBugModal(){
    const modal = document.getElementById('bug-modal');
    if(!modal) return;
    modal.setAttribute('aria-hidden','true');
    modal.classList.remove('show');
    currentModalBugId = null;
  }

  function setLocal(i, v){
    if(i<0 || i>=N) return `Index ${i} out of range`;
    // increment local version for this index
    versionCounter++;
    localState[i].value = v;
    localState[i].version = versionCounter;
    // Bug A: if active and there was a prior setAll, mark this local as tainted so get returns setAll
    if(activeBugs.has('A') && globalState.version > 0){
      localState[i].bugA = true;
    } else {
      delete localState[i].bugA;
    }
    return `set(${i}, ${JSON.stringify(v)}) => stored (v${localState[i].version})`;
  }

  function setAll(v){
    versionCounter++;
    globalState.value = v;
    globalState.version = versionCounter;
    // Bug C: if active, let existing locals keep precedence (mark them)
    if(activeBugs.has('C')){
      for(let i=0;i<N;i++){
        if(typeof localState[i].value !== 'undefined'){
          localState[i].bugC = true;
        }
      }
    } else {
      // clear any previous bugC marks
      for(let i=0;i<N;i++) delete localState[i].bugC;
    }
    return `setAll(${JSON.stringify(v)}) => global v${globalState.version}`;
  }

  function get(i){
    if(i<0 || i>=N) return `Index ${i} out of range`;
    const local = localState[i];
    const g = globalState;
    // Bug overrides (when active)
    // If Bug A marked on this local, return global (ignore the local)
    if(local.bugA){
      if(g.version>0) return {result: g.value, reason: 'bugA: local ignored after setAll'};
    }
    // If Bug C marked, prefer local even if setAll is newer
    if(local.bugC && typeof local.value !== 'undefined'){
      return {result: local.value, reason: 'bugC: local incorrectly preferred'};
    }

    // Default correct behavior: compare versions
    if(local.version >= g.version && local.value !== undefined){
      return {result: local.value, reason: `local v${local.version} >= global v${g.version}`};
    } else if(g.version>0){
      return {result: g.value, reason: `global v${g.version} > local v${local.version}`};
    } else {
      return {result: undefined, reason: 'no value set'};
    }
  }

  function tryParseValue(raw){
    if(raw === undefined || raw === null || raw === '') return undefined;
    try{ return JSON.parse(raw); }catch(e){ return raw; }
  }

  // parse commands like: set(1,1)  setAll(2)  get(1)
  function parseAndExecute(cmd){
    const s = (cmd || '').trim();
    if(!s) return 'empty command';

    // normalize: remove trailing semicolon
    const t = s.replace(/;$/,'').trim();

    // setAll(value)
    const mSetAll = t.match(/^setAll\s*\((.*)\)\s*$/i);
    if(mSetAll){
      const raw = mSetAll[1].trim();
      const v = tryParseValue(raw);
      const msg = setAll(v);
      appendLog(msg);
      renderGlobal();
      return msg;
    }

    // set(index, value)
    const mSet = t.match(/^set\s*\(\s*(\d+)\s*,\s*(.*)\)\s*$/i);
    if(mSet){
      const i = Number(mSet[1]);
      const raw = mSet[2].trim();
      const v = tryParseValue(raw);
      const msg = setLocal(i, v);
      appendLog(msg);
      renderCells();
      return msg;
    }

    // get(index)
    const mGet = t.match(/^get\s*\(\s*(\d+)\s*\)\s*$/i);
    if(mGet){
      const i = Number(mGet[1]);
      const res = get(i);
      const display = typeof res.result === 'undefined' ? 'undefined' : JSON.stringify(res.result);
      const msg = `get(${i}) => ${display}`; // do not display internal reason/version info
      appendLog(msg);
      return msg;
    }

    return 'Unknown command. Use set(i,v), setAll(v) or get(i)';
  }

  // wire UI
  cmdSubmit.addEventListener('click', function(e){
    e.preventDefault();
    const cmd = cmdInput.value;
    const res = parseAndExecute(cmd);
    // Only show output for get(...) calls
    const isGet = /^\s*get\s*\(/i.test(cmd);
  outEl.textContent = isGet ? res : '(empty)';
    // keep focus on input
    cmdInput.focus();
  });

  cmdClear.addEventListener('click', function(){ cmdInput.value = ''; outEl.textContent = '(empty)'; });

  // clear everything: setAll (global), local array, log, output and version counter
  function resetAll(){
    // reset model
    versionCounter = 0;
    // Bug B: if active, do not clear the global setAll object
    if(!activeBugs.has('B')){
      globalState = { value: null, version: 0 };
    }
    localState = Array.from({length:N}).map(()=>({value: undefined, version: 0}));
    // clear UI
    oplogEl.innerHTML = '';
    cmdInput.value = '';
  outEl.textContent = '(empty)';
    renderCells();
    renderGlobal();
  }

  // wire full clear to the same button id
  cmdClear.addEventListener('click', function(){ resetAll(); });

  // allow Enter key to submit the command
  cmdInput.addEventListener('keydown', function(e){
    if(e.key === 'Enter'){
      e.preventDefault();
      cmdSubmit.click();
    }
  });

  // no examples button in simplified console

  // initial render
  renderCells();
  renderGlobal();

  // --- bug manager helpers and wiring ---
  function addRandomBugs(){
    const opts = ['A','B','C'];
    // pick 1-2 random bugs to add
    const count = Math.random() < 0.6 ? 1 : 2;
    const picked = new Set();
    while(picked.size < count){
      picked.add(opts[Math.floor(Math.random()*opts.length)]);
    }
    picked.forEach(b => activeBugs.add(b));
  // log only the bug keys (letters) when adding randomly; full descriptions are shown by 'revealBugs'
    const letters = Array.from(picked);
    appendLog(letters.join(', '));
    // update any existing local marks if needed
    renderCells();
    renderGlobal();
    return letters;
  }

  function revealBugs(){
    if(activeBugs.size === 0){
      appendLog('No active bugs currently');
      return [];
    }
    const list = Array.from(activeBugs).map(k=>`${k}: ${BUG_DESCRIPTIONS[k]}`);
    appendLog('Active bugs: ' + list.join(' | '));
    return list;
  }

  function resetBugs(){
    activeBugs.clear();
    // clear any bug flags on locals
    for(let i=0;i<N;i++){ delete localState[i].bugA; delete localState[i].bugC; }
    appendLog('System returned to clean state (bugs removed)');
    renderCells();
    renderGlobal();
  }

  // wire buttons
  if(addBugsBtn) addBugsBtn.addEventListener('click', function(){ addRandomBugs(); });
  if(revealBugsBtn) revealBugsBtn.addEventListener('click', function(){ revealBugs(); });
  if(resetSoftwareBtn) resetSoftwareBtn.addEventListener('click', function(){ resetBugs(); resetAll(); });

  // wire save bug and bug-cards
  const saveBugBtn = document.getElementById('save-bug');
  if(saveBugBtn) saveBugBtn.addEventListener('click', function(){ saveBug(); });
  const closeBugModalBtn = document.getElementById('close-bug-modal');
  if(closeBugModalBtn) closeBugModalBtn.addEventListener('click', function(){ closeBugModal(); });
  // initial render of any existing saved bugs
  renderBugCards();

})();
