/**
 * Keeps what somebody types into a form before the page's code has arrived.
 *
 * The server sends a finished form, and on a slow connection a visitor fills it
 * in seconds before React takes the page over. React does not see those events:
 * the text stayed on the screen while the form's own state was empty, so the
 * next key press cleared the demo request, and "forgot password" sent an empty
 * address with the typed one still in the field. A form sent that early
 * reloaded the page.
 *
 * An inline script, because it has to listen before any bundle is there. It
 * remembers the fields that changed and the form that was sent, waits until
 * React has taken each of them over (its props on the DOM node, the sign
 * e2e/support/test.ts uses too), and then tells React what the visitor did:
 * the change first, the sending last. The last button pressed (the menu of a
 * phone) is pressed again too, for ten seconds and unless something else was
 * clicked since. A form with an `action` works without
 * code and is left alone. A press or a sending kept for later is stopped here:
 * React can take a part of the page over at the very moment of the event, and
 * would then act twice. Nothing is stored outside the page's own memory.
 */
export const EARLY_INPUT = `(function(){try{
var fields=new Map(),sent=null,tap=null,timer=0,ends=0;
var owned=function(e){return Object.keys(e).some(function(k){return k.indexOf('__reactProps$')===0;});};
var tick=function(e){return e.type==='checkbox'||e.type==='radio';};
var state=function(e){return tick(e)?e.checked:e.value;};
var tell=function(e,v){
if(tick(e)){if(e.type==='radio'&&!v)return;e.checked=!v;e.click();return;}
if(e.type!=='file'){
var a=null,b=null;try{a=e.selectionStart;b=e.selectionEnd;}catch(x){}
e.value='';
Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,v);
try{if(a!==null&&document.activeElement===e)e.setSelectionRange(a,b);}catch(x){}
if(e.tagName!=='SELECT')e.dispatchEvent(new Event('input',{bubbles:true}));
}
e.dispatchEvent(new Event('change',{bubbles:true}));
};
var look=function(){
fields.forEach(function(f,e){
if(!e.isConnected){fields.delete(e);return;}
if(!owned(e))return;
if(!f.seen){f.seen=1;return;}
fields.delete(e);tell(e,f.v);
});
if(sent&&!sent.form.isConnected)sent=null;
if(sent&&!fields.size&&owned(sent.form)){
if(sent.seen){var s=sent;sent=null;s.form.requestSubmit(s.by&&s.by.isConnected?s.by:undefined);}
else sent.seen=1;
}
if(tap&&(!tap.on.isConnected||Date.now()>tap.till))tap=null;
if(tap&&owned(tap.on)){
if(tap.seen){var b=tap.on;tap=null;b.click();}
else tap.seen=1;
}
if((!fields.size&&!sent&&!tap)||Date.now()>ends){clearInterval(timer);timer=0;}
};
var wait=function(){ends=Date.now()+60000;if(!timer)timer=setInterval(look,60);};
var changed=function(ev){
var e=ev.target;
if(!e||!/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName))return;
if(owned(e)){fields.delete(e);return;}
fields.set(e,{v:state(e),seen:0});wait();
};
addEventListener('input',changed,true);
addEventListener('change',changed,true);
addEventListener('click',function(ev){
var b=ev.target&&ev.target.closest&&ev.target.closest('button');
tap=null;
if(!b||b.disabled||owned(b)||(b.form&&b.type==='submit'))return;
ev.stopImmediatePropagation();tap={on:b,seen:0,till:Date.now()+10000};wait();
},true);
addEventListener('submit',function(ev){
var f=ev.target;
if(f.hasAttribute('action')||owned(f))return;
ev.preventDefault();ev.stopImmediatePropagation();sent={form:f,by:ev.submitter,seen:0};wait();
},true);
}catch(e){}})();`;
