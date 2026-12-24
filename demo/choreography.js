(() => {
 const F=window.film, log=window.filmLog=[];
 const cursor=document.createElement('div');cursor.className='demo-pointer';document.body.append(cursor);
 const click=(selector,predicate=()=>true)=>{const el=[...document.querySelectorAll(selector)].find(predicate);if(!el)throw Error('Missing control: '+selector);const r=el.getBoundingClientRect();cursor.style.left=(r.x+r.width/2)+'px';cursor.style.top=(r.y+r.height/2)+'px';cursor.classList.remove('pulse');void cursor.offsetWidth;cursor.classList.add('pulse');el.click();};
 const button=(text)=>click('button',e=>e.getAttribute('aria-label')===text||e.textContent.trim()===text);
 const tab=(text)=>click('[role=tab]',e=>e.textContent.trim()===text);
 const key=k=>window.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}));
 const cue=(a,b='')=>F.copy(a,b);
 const seek=t=>{const e=document.querySelector('input[aria-label=Seek]');if(!e)throw Error('Missing seek');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,t);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
 const shots=[
 [0,()=>{document.querySelector('.film').style.opacity='1';F.view('intro');F.copy('');F.camera('wide');F.tag('');}],
 [4,()=>cue('Your course material. In motion.')],
 [8,()=>{F.view('library');cue('Start with your own material.','01 / BRING IT IN');}],
 [12,()=>{click('button',e=>e.textContent.includes('Sampling Distributions.pdf'));F.camera('wide');}],
 [16,()=>{tab('Original PDF');cue('When reading it isn’t enough.','THE BARRIER');}],
 [20,()=>{F.camera('left');cue('Same material. A different way in.');}],
 [24,()=>{tab('Sections');F.camera('wide');cue('Pick the part you need.','02 / CHOOSE YOUR FOCUS');}],
 [25,()=>button('Make a video')],
 [27,()=>click('[role=treeitem]',e=>e.textContent.includes('7.1.1.'))],
 [30,()=>{click('button',e=>e.textContent.includes('Make video ·'));cue('One section. One clear explanation.','03 / WATCH IT CLICK');}],
 [34,()=>F.tag('Saved lesson replay · generation wait omitted')],
 [38,()=>{F.camera('focus');cue('Not just a summary. A visual explanation.');}],
 [44,()=>{F.camera('wide');cue('Follow the idea, one beat at a time.');}],
 [50,()=>cue('A parameter describes the population.','TRY IT / PARAMETER VS. STATISTIC')],
 [56,()=>{F.camera('focus');cue('Then check what you understood.','04 / PUT IT INTO PRACTICE');}],
 [59,()=>click('button[role=radio]',e=>e.textContent.includes('fixed but usually unknown'))],
 [62,()=>{button('Continue');F.camera('wide');cue('Make the distinction. Keep going.');}],
 [66,()=>{seek(79);cue('Need a second explanation?','05 / ASK AT THE MOMENT OF CONFUSION');}],
 [72,()=>{click('button[aria-label^="Question at"]');F.tag('Real saved Q&A from this lesson');cue('Ask without losing your place.');}],
 [76,()=>{F.camera('right');cue('The question stays attached to the lesson.');}],
 [82,()=>{cue('An answer about what you’re learning.');}],
 [88,()=>{F.camera('wide');button('Resume');cue('Straight back to your train of thought.','06 / PICK UP WHERE YOU LEFT OFF');}],
 [94,()=>{button('Textbook');cue('Keep the source beside the explanation.','07 / STAY GROUNDED');}],
 [98,()=>F.camera('right')],
 [102,()=>{button('Transcript');F.camera('wide');cue('Read along. Revisit a sentence.','08 / YOUR WAY IN');}],
 [108,()=>{button('Close panel');key(' ');cue('Pause with the keyboard. Take your time.');}],
 [112,()=>{button('Playback speed');F.camera('left');cue('Set a pace that works for you.');}],
 [114,()=>button('0.75×')],
 [116,()=>{key(' ');F.camera('wide');cue('Watch. Read. Ask. Understand.');}],
 [120,()=>{F.view('end');F.copy('');}],
 [132,()=>{window.filmDone=true;}]
 ];
 window.filmStart=Date.now()+2500;
 for(const [t,fn] of shots)setTimeout(()=>{try{fn();log.push({at:t,ok:true});}catch(e){log.push({at:t,error:String(e)});console.error('Film action',t,e);}},window.filmStart-Date.now()+t*1000);
 return {start:window.filmStart,duration:132,shots:shots.length};
})()
